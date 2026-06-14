import os
import torch
import torch.nn as nn
import torch.nn.functional as F
import nibabel as nib
import numpy as np
import SimpleITK as sitk
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from skimage.measure import marching_cubes
from skimage.filters import gaussian
import plotly.graph_objects as go
from scipy import ndimage as _ndi


# DEVICE 
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print(f"[predictions] Using device: {device}")

# CONSTANTS
TARGET_SPACING = (1.0, 1.0, 1.0)
TARGET_SHAPE   = (128, 128, 128)
NUM_MODALITIES = 4
ALL_MODALITIES = ["t1", "t1c", "t2", "flair"]   # note: t1c not t1ce
MODEL_PATH     = os.getenv("MODEL_PATH", "epoch_048.pt")
THRESHOLD      = 0.5


DEFAULT_TUMOR_TYPES = ["healthy", "glioma", "meningioma", "metastasis"]


# MODEL ARCHITECTURE 

class DoubleConv(nn.Module):
    def __init__(self, in_ch, out_ch):
        super().__init__()
        num_groups = max(1, min(out_ch // 4, 8))
        self.conv = nn.Sequential(
            nn.Conv3d(in_ch, out_ch, 3, padding=1),
            nn.GroupNorm(num_groups, out_ch),
            nn.ReLU(inplace=True),
            nn.Conv3d(out_ch, out_ch, 3, padding=1),
            nn.GroupNorm(num_groups, out_ch),
            nn.ReLU(inplace=True),
        )
    def forward(self, x):
        return self.conv(x)


class AttentionGate(nn.Module):
    def __init__(self, g_ch, x_ch, int_ch):
        super().__init__()
        self.Wg   = nn.Conv3d(g_ch, int_ch, 1)
        self.Wx   = nn.Conv3d(x_ch, int_ch, 1)
        self.psi  = nn.Sequential(nn.Conv3d(int_ch, 1, 1), nn.Sigmoid())
        self.relu = nn.ReLU(inplace=True)

    def forward(self, g, x):
        return x * self.psi(self.relu(self.Wg(g) + self.Wx(x)))


class Up(nn.Module):
    def __init__(self, in_ch, out_ch):
        super().__init__()
        self.up   = nn.ConvTranspose3d(in_ch, out_ch, 2, stride=2)
        self.att  = AttentionGate(out_ch, out_ch, out_ch // 2)
        self.conv = DoubleConv(in_ch, out_ch)

    def forward(self, x1, x2):
        x1 = self.up(x1)
        x2 = self.att(x1, x2)
        return self.conv(torch.cat([x2, x1], dim=1))


class AttentionUNet3D(nn.Module):
    def __init__(self, num_tumor_types: int = 2):
        super().__init__()
        self.modality_embed = nn.Parameter(torch.zeros(1, NUM_MODALITIES, 1, 1, 1))
        self.inc  = DoubleConv(NUM_MODALITIES, 16)
        self.d1   = nn.Sequential(nn.MaxPool3d(2), DoubleConv(16,  32))
        self.d2   = nn.Sequential(nn.MaxPool3d(2), DoubleConv(32,  64))
        self.d3   = nn.Sequential(nn.MaxPool3d(2), DoubleConv(64,  128))
        self.d4   = nn.Sequential(nn.MaxPool3d(2), DoubleConv(128, 256))
        self.u1   = Up(256, 128)
        self.u2   = Up(128, 64)
        self.u3   = Up(64,  32)
        self.u4   = Up(32,  16)
        self.outc = nn.Conv3d(16, 1, 1)
        self.cls_pool = nn.AdaptiveAvgPool3d((2, 2, 2))

        stats_in = NUM_MODALITIES * 4 + NUM_MODALITIES
        self.stats_proj = nn.Sequential(
            nn.Linear(stats_in, 128), nn.LayerNorm(128), nn.GELU(), nn.Dropout(0.2),
            nn.Linear(128, 64), nn.GELU(),
        )
        cls_in = 256 * 8 + 128 * 8 + NUM_MODALITIES + 64
        self.classifier = nn.Sequential(
            nn.Linear(cls_in, 512), nn.LayerNorm(512), nn.GELU(), nn.Dropout(0.4),
            nn.Linear(512, 256), nn.GELU(), nn.Dropout(0.3),
            nn.Linear(256, num_tumor_types),
        )
        fg_ratio = 0.06
        nn.init.constant_(self.outc.bias, np.log(fg_ratio / (1.0 - fg_ratio)))
        nn.init.normal_(self.outc.weight, mean=0.0, std=0.01)

    def forward(self, x, modality_mask):
        mm5d     = modality_mask[:, :, None, None, None]
        x_flat   = (x * mm5d).flatten(2)
        stats    = torch.cat([
            x_flat.mean(dim=2), x_flat.std(dim=2),
            x_flat.min(dim=2).values, x_flat.max(dim=2).values,
            modality_mask,
        ], dim=1)
        stats_feat = self.stats_proj(stats)

        x_enc = x * mm5d + self.modality_embed
        x1 = self.inc(x_enc)
        x2 = self.d1(x1)
        x3 = self.d2(x2)
        x4 = self.d3(x3)
        x5 = self.d4(x4)

        xd = self.u1(x5, x4)
        xd = self.u2(xd, x3)
        xd = self.u3(xd, x2)
        xd = self.u4(xd, x1)
        seg_logits = 8.0 * torch.tanh(self.outc(xd) / 8.0)

        gap_bottle = self.cls_pool(x5).flatten(1)
        gap_mid    = self.cls_pool(x4).flatten(1)
        cls_logits = self.classifier(
            torch.cat([gap_bottle, gap_mid, modality_mask, stats_feat], dim=1)
        )
        return seg_logits, cls_logits


# MODEL LOADING 
_model: AttentionUNet3D | None = None
_tumor_types: list[str] = DEFAULT_TUMOR_TYPES


def load_model():
    global _model, _tumor_types

    if _model is not None:
        return _model, _tumor_types

    if not os.path.exists(MODEL_PATH):
        raise FileNotFoundError(
            f"Model checkpoint not found at '{MODEL_PATH}'. "
            "Set MODEL_PATH environment variable to the correct path."
        )

    ckpt = torch.load(MODEL_PATH, map_location=device, weights_only=False)

    # Auto-detect number of tumor types from checkpoint weights
    cls_keys = sorted(
        [k for k in ckpt["model_state"] if k.startswith("classifier.") and k.endswith(".weight")],
        key=lambda k: int(k.split(".")[1]),
    )
    num_tumor_types = ckpt["model_state"][cls_keys[-1]].shape[0]

    # Use tumor type names from checkpoint if available
    if "tumor_types" in ckpt:
        _tumor_types = ckpt["tumor_types"]
    else:
        # Fallback
        _tumor_types = DEFAULT_TUMOR_TYPES[:num_tumor_types]
        if len(_tumor_types) < num_tumor_types:
            _tumor_types += [f"type_{i}" for i in range(len(_tumor_types), num_tumor_types)]

    net = AttentionUNet3D(num_tumor_types=num_tumor_types).to(device)
    net.load_state_dict(ckpt["model_state"], strict=True)
    net.eval()

    _model = net
    print(f"[predictions] Loaded '{MODEL_PATH}' — "
          f"epoch {ckpt.get('epoch', '?')}, "
          f"classes ({num_tumor_types}): {_tumor_types}")
    return _model, _tumor_types


try:
    load_model()
except FileNotFoundError as e:
    print(f"[predictions] WARNING: {e}")


# PREPROCESSING

def _resample(img: sitk.Image) -> sitk.Image:
    orig_spacing = img.GetSpacing()
    orig_size    = img.GetSize()
    new_size = [
        int(round(orig_size[i] * orig_spacing[i] / TARGET_SPACING[i]))
        for i in range(3)
    ]
    res = sitk.ResampleImageFilter()
    res.SetOutputSpacing(TARGET_SPACING)
    res.SetSize(new_size)
    res.SetOutputDirection(img.GetDirection())
    res.SetOutputOrigin(img.GetOrigin())
    res.SetInterpolator(sitk.sitkLinear)
    return res.Execute(img)


def _center_crop_or_pad(vol: np.ndarray) -> np.ndarray:
    tz, ty, tx = TARGET_SHAPE
    z, y, x    = vol.shape
    out = np.zeros(TARGET_SHAPE, dtype=vol.dtype)
    z0 = max((tz - z) // 2, 0);  zs = max((z - tz) // 2, 0);  zl = min(z, tz)
    y0 = max((ty - y) // 2, 0);  ys = max((y - ty) // 2, 0);  yl = min(y, ty)
    x0 = max((tx - x) // 2, 0);  xs = max((x - tx) // 2, 0);  xl = min(x, tx)
    out[z0:z0+zl, y0:y0+yl, x0:x0+xl] = vol[zs:zs+zl, ys:ys+yl, xs:xs+xl]
    return out


def _load_modality(path: str):
    if not path or not os.path.exists(path):
        return np.zeros(TARGET_SHAPE, dtype=np.float32), None
    itk_img = sitk.ReadImage(path)
    itk_img = _resample(itk_img)
    arr     = sitk.GetArrayFromImage(itk_img).astype(np.float32)
    arr     = _center_crop_or_pad(arr)
    p1, p99 = np.percentile(arr, (1, 99))
    arr     = np.clip(arr, p1, p99)
    arr     = (arr - arr.mean()) / (arr.std() + 1e-6)
    return np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32), itk_img

def _build_tensors(modality_paths: dict):
    channels, mm, ref_sitk = [], [], None
    for mod in ALL_MODALITIES:
        path = modality_paths.get(mod)
        arr, itk_img = _load_modality(path)   # handles None/missing internally
        present = itk_img is not None
        channels.append(arr)
        mm.append(1.0 if present else 0.0)
        if present and ref_sitk is None:
            ref_sitk = itk_img
        print(f"[DEBUG] {mod}: {'ok' if present else 'MISSING — zeroed'}")

    image  = np.stack(channels, axis=0)[None, ...]
    mm_arr = np.array(mm, dtype=np.float32)[None, :]
    print(f"[DEBUG] mm_tensor: {mm_arr}")
    print(f"[DEBUG] image tensor shape: {image.shape}")
    return (
        torch.tensor(image).float(),
        torch.tensor(mm_arr).float(),
        ref_sitk,
    )

# XAI — GRAD-CAM 

class _GradCAMHook:
    def __init__(self, layer: nn.Module):
        self._acts = self._grads = None
        self._fh = layer.register_forward_hook(
            lambda m, i, o: setattr(self, "_acts", o.detach()))
        self._bh = layer.register_full_backward_hook(
            lambda m, gi, go: setattr(self, "_grads", go[0].detach()))

    def remove(self):
        self._fh.remove()
        self._bh.remove()


def _run_gradcam(net, x, mm, cls_idx) -> np.ndarray:
    hook = _GradCAMHook(net.d4[1])
    x_g  = x.requires_grad_(True)
    with torch.enable_grad():
        _, cls_logits = net(x_g, mm)
        net.zero_grad()
        cls_logits[0, cls_idx].backward()

    weights = hook._grads.mean(dim=(2, 3, 4), keepdim=True)
    cam     = F.relu((weights * hook._acts).sum(dim=1, keepdim=True))
    cam     = F.interpolate(cam, size=x.shape[2:], mode="trilinear", align_corners=False)
    cam     = cam.squeeze().cpu().numpy()
    hook.remove()

    vmin, vmax = cam.min(), cam.max()
    if vmax - vmin > 1e-8:
        cam = (cam - vmin) / (vmax - vmin)
    return cam.astype(np.float32)


# VISUALIZATION 

def _best_slice(volume: np.ndarray, guide: np.ndarray = None) -> int:
    src       = guide if guide is not None else volume
    per_slice = np.array([src[i].mean() for i in range(src.shape[0])])
    smoothed  = np.convolve(per_slice, np.ones(3) / 3.0, mode="same")
    return int(np.argmax(smoothed))


def _save_location_map(
    bg_arr:   np.ndarray,
    mask:     np.ndarray,
    prob_map: np.ndarray,
    cam:      np.ndarray,
    scan_dir: str,
) -> str:
    # Best slice for tumor overlay
    tumor_per_slice = mask.sum(axis=(1, 2))
    if tumor_per_slice.sum() > 0:
        best_slice_tumor = int(tumor_per_slice.argmax())
    else:
        best_slice_tumor = TARGET_SHAPE[0] // 2

    # Best slice for Grad-CAM
    best_slice_cam = _best_slice(cam)

    brain_tumor = bg_arr[best_slice_tumor]
    prob_slice  = prob_map[best_slice_tumor]
    tumor_slice = (prob_slice > THRESHOLD).astype(np.uint8)

    brain_cam   = bg_arr[best_slice_cam]
    cam_slice   = cam[best_slice_cam]

    def norm(arr):
        mn, mx = arr.min(), arr.max()
        return (arr - mn) / (mx - mn + 1e-8)

    brain_tumor_norm = norm(brain_tumor)
    brain_cam_norm   = norm(brain_cam)
    masked_tumor     = np.ma.masked_where(tumor_slice == 0, tumor_slice.astype(float))

    fig, axes = plt.subplots(1, 3, figsize=(15, 5))
    fig.patch.set_facecolor("black")

    # Panel 1 - raw brain at tumor slice
    axes[0].imshow(brain_tumor_norm, cmap="gray", origin="lower")
    axes[0].set_title("Brain Scan (FLAIR)", color="white", fontsize=13)
    axes[0].axis("off")
    axes[0].set_facecolor("black")

    # Panel 2 - tumor overlay at mask-best slice
    axes[1].imshow(brain_tumor_norm, cmap="gray", origin="lower")
    if mask.sum() > 0:
        axes[1].imshow(masked_tumor, cmap="autumn", alpha=0.5, origin="lower")
    axes[1].set_title("Tumor Location", color="white", fontsize=13)
    axes[1].axis("off")
    axes[1].set_facecolor("black")

    # Panel 3 - Grad-CAM at CAM-best slice
    axes[2].imshow(brain_cam_norm, cmap="gray", origin="lower")
    axes[2].imshow(cam_slice, cmap="jet", alpha=0.55, origin="lower", vmin=0, vmax=1)
    axes[2].set_title("Grad-CAM Attention", color="white", fontsize=13)
    axes[2].axis("off")
    axes[2].set_facecolor("black")

    plt.tight_layout(pad=2.0)
    map_path = os.path.join(scan_dir, "location_map.png").replace("\\", "/")
    plt.savefig(map_path, facecolor="black", dpi=150)
    plt.close()
    return map_path


# PLOTLY 3D VIEWER 

def _save_3d_viewer(t1_path: str | None, cam: np.ndarray, scan_dir: str) -> None:
    try:

        # brain mask in 128^3 space 
        brain_mask = None
        if t1_path and os.path.exists(t1_path):
            try:
                t1_itk = sitk.ReadImage(t1_path)
                t1_itk = _resample(t1_itk)
                t1_arr = sitk.GetArrayFromImage(t1_itk).astype(np.float32)
                t1_arr = _center_crop_or_pad(t1_arr)
                brain_mask = (t1_arr > 0)
                brain_mask = _ndi.binary_fill_holes(brain_mask)
            except Exception:
                brain_mask = None

        if brain_mask is None:
            brain_mask = (cam > 0.01)

        rng = np.random.default_rng(42)

        # brain SURFACE voxels (shell only, not interior) 
        # Erode the mask by 3 voxels; surface = original − eroded
        eroded       = _ndi.binary_erosion(brain_mask, iterations=3)
        surface_mask = brain_mask & ~eroded

        surf_idx = np.argwhere(surface_mask)
        n_surf   = min(30_000, len(surf_idx))
        surf_idx = surf_idx[rng.choice(len(surf_idx), n_surf, replace=False)]
        sz, sy, sx = surf_idx[:, 0], surf_idx[:, 1], surf_idx[:, 2]

        # brain INTERIOR ghost 
        interior_mask = eroded.copy()
        inter_idx = np.argwhere(interior_mask)
        n_inter   = min(6_000, len(inter_idx))
        inter_idx = inter_idx[rng.choice(len(inter_idx), n_inter, replace=False)]
        iz, iy, ix_ = inter_idx[:, 0], inter_idx[:, 1], inter_idx[:, 2]

        # activation voxels (top 10 % of Grad-CAM) 
        cam_thr = float(np.percentile(cam, 90))
        cam_thr = max(cam_thr, 0.25)
        act_idx = np.argwhere(cam >= cam_thr)
        n_act = min(12_000, len(act_idx))
        if len(act_idx) > n_act:
            act_idx = act_idx[rng.choice(len(act_idx), n_act, replace=False)]
        az, ay, ax_ = act_idx[:, 0], act_idx[:, 1], act_idx[:, 2]
        act_vals = cam[az, ay, ax_]
        if act_vals.max() > act_vals.min():
            act_vals_norm = (act_vals - act_vals.min()) / (act_vals.max() - act_vals.min())
        else:
            act_vals_norm = np.ones_like(act_vals)

        # build Plotly figure
        fig = go.Figure()

        # Interior ghost 
        fig.add_trace(go.Scatter3d(
            x=ix_.tolist(), y=iy.tolist(), z=iz.tolist(),
            mode='markers',
            name='Brain interior',
            showlegend=False,
            marker=dict(size=1.0, color='rgb(140, 150, 170)', opacity=0.03),
            hoverinfo='skip',
        ))

        # Brain surface shell 
        fig.add_trace(go.Scatter3d(
            x=sx.tolist(), y=sy.tolist(), z=sz.tolist(),
            mode='markers',
            name='Brain surface',
            marker=dict(size=2.0, color='rgb(190, 200, 220)', opacity=0.22),
            hoverinfo='skip',
        ))

        # Activation - warm-coloured dots, opaque, larger
        fig.add_trace(go.Scatter3d(
            x=ax_.tolist(), y=ay.tolist(), z=az.tolist(),
            mode='markers',
            name='Grad-CAM activation',
            marker=dict(
                size=3.5,
                color=act_vals_norm.tolist(),
                colorscale=[
                    [0.0,  'rgb(255, 120,  20)'],
                    [0.5,  'rgb(255, 200,  10)'],
                    [1.0,  'rgb(255, 255, 160)'],
                ],
                opacity=0.85,
                showscale=True,
                colorbar=dict(
                    title=dict(text='Activation', font=dict(color='#aaa', size=11)),
                    tickfont=dict(color='#aaa', size=10),
                    thickness=12,
                    len=0.45,
                    x=1.0,
                ),
            ),
            hovertemplate='Activation: %{marker.color:.2f}<extra></extra>',
        ))

        # layout
        s = 128
        fig.update_layout(
            margin=dict(l=0, r=0, t=0, b=0),
            paper_bgcolor='rgb(8, 9, 14)',
            scene=dict(
                bgcolor='rgb(8, 9, 14)',
                xaxis=dict(visible=False, range=[0, s]),
                yaxis=dict(visible=False, range=[0, s]),
                zaxis=dict(visible=False, range=[0, s]),
                aspectmode='cube',
                camera=dict(
                    eye=dict(x=1.6, y=-1.6, z=0.9),
                    up=dict(x=0, y=0, z=1),
                ),
            ),
            legend=dict(
                font=dict(color='#ccc', size=11),
                bgcolor='rgba(0,0,0,0)',
                x=0.01, y=0.99,
            ),
            uirevision='brain3d',
        )

        out_path = os.path.join(scan_dir, "viewer_3d.html").replace("\\", "/")
        fig.write_html(
            out_path,
            include_plotlyjs='cdn',   # loads Plotly from CDN — keeps file tiny
            full_html=True,
            config=dict(displaylogo=False, responsive=True),
        )
        print(f"[predictions] viewer_3d.html saved ({os.path.getsize(out_path)//1024} KB)")

    except Exception as exc:
        print(f"[predictions] viewer_3d skipped: {exc}")


# COMPOSITE 3D VOLUME 

def _save_composite_3d(t1_path: str | None, cam: np.ndarray,
                       scan_dir: str, affine: np.ndarray) -> None:
  
    try:
        # brain mask
        brain_mask = None
        if t1_path and os.path.exists(t1_path):
            try:
                t1_itk = sitk.ReadImage(t1_path)
                t1_itk = _resample(t1_itk)
                t1_arr = sitk.GetArrayFromImage(t1_itk).astype(np.float32)
                t1_arr = _center_crop_or_pad(t1_arr)
                brain_mask = t1_arr > 0          # skull-stripped BraTS: bg == 0
                # Normalize brain tissue to 0.10–0.45
                mn, mx = t1_arr[brain_mask].min(), t1_arr[brain_mask].max()
                t1_norm = np.zeros_like(t1_arr)
                t1_norm[brain_mask] = 0.10 + 0.35 * (t1_arr[brain_mask] - mn) / (mx - mn + 1e-8)
            except Exception:
                brain_mask = None

        if brain_mask is None:
            # Fallback: use absolute value of z-scored viewer volume as brain proxy
            # High |z-score| = brain tissue, near-zero = background
            t1_viewer_path = os.path.join(scan_dir, "t1_viewer.nii.gz")
            if os.path.exists(t1_viewer_path):
                t1_z = nib.load(t1_viewer_path).get_fdata(dtype=np.float32)
                t1_abs = np.abs(t1_z)
                pct99 = float(np.percentile(t1_abs, 99))
                t1_norm = np.clip(t1_abs / (pct99 + 1e-8), 0, 1)
                t1_norm = 0.10 + 0.35 * t1_norm  # map to 0.10–0.45
                brain_mask = t1_abs > 0.05
            else:
                t1_norm = np.zeros_like(cam)
                brain_mask = np.zeros_like(cam, dtype=bool)

        # composite assembly 
        composite = np.zeros(cam.shape, dtype=np.float32)
        composite[brain_mask] = t1_norm[brain_mask]

        # Activation: top 15% of Grad-CAM values -> 0.65–1.00
        cam_thresh = float(np.percentile(cam, 85))
        cam_thresh = max(cam_thresh, 0.20)
        act_mask = cam >= cam_thresh
        if act_mask.any():
            act_vals = cam[act_mask]
            act_norm = (act_vals - act_vals.min()) / (act_vals.max() - act_vals.min() + 1e-8)
            composite[act_mask] = 0.65 + 0.35 * act_norm

        out_path = os.path.join(scan_dir, "composite_3d.nii.gz").replace("\\", "/")
        nib.save(nib.Nifti1Image(composite, affine), out_path)
        print(f"[predictions] composite_3d saved: brain {brain_mask.sum()} vx, "
              f"activation {act_mask.sum()} vx")

    except Exception as exc:
        print(f"[predictions] composite_3d skipped: {exc}")


# MESH GENERATION 

def _write_obj(path: str, verts: np.ndarray, faces: np.ndarray) -> None:
    """Write a minimal Wavefront OBJ file (vertices + triangular faces)."""
    with open(path, "w") as f:
        for v in verts:
            f.write(f"v {v[0]:.4f} {v[1]:.4f} {v[2]:.4f}\n")
        for face in faces:
            # OBJ faces are 1-indexed
            f.write(f"f {face[0]+1} {face[1]+1} {face[2]+1}\n")


def _largest_component(binary_vol: np.ndarray) -> np.ndarray:
    """Keep only the largest connected component of a binary volume."""
    from scipy import ndimage as _ndi
    labeled, _ = _ndi.label(binary_vol)
    if labeled.max() == 0:
        return binary_vol
    sizes = np.bincount(labeled.ravel())
    sizes[0] = 0
    return (labeled == sizes.argmax()).astype(np.uint8)


def _save_meshes(t1_path: str | None, cam: np.ndarray, scan_dir: str) -> None:

    try:
        # brain surface 
        # Use the original (un-z-scored) T1 where background == 0 exactly.
        # Resample & crop to 128³ without z-scoring so we can threshold at > 0.
        brain_mask_128 = None
        if t1_path and os.path.exists(t1_path):
            try:
                t1_itk = sitk.ReadImage(t1_path)
                t1_itk = _resample(t1_itk)
                t1_arr = sitk.GetArrayFromImage(t1_itk).astype(np.float32)
                t1_arr = _center_crop_or_pad(t1_arr)
                # Background is exactly 0 in skull-stripped BraTS data
                brain_mask_128 = (t1_arr > 0).astype(np.uint8)
            except Exception:
                pass

        if brain_mask_128 is None:
            # Fallback: use absolute z-score threshold to separate brain from bg
            from scipy import ndimage as _ndi
            bg_abs = np.abs(cam)   # crude proxy — not ideal but better than nothing
            brain_mask_128 = (bg_abs > 0.01).astype(np.uint8)

        # Fill internal holes, keep largest component, smooth for a clean surface
        from scipy import ndimage as _ndi
        brain_filled = _ndi.binary_fill_holes(brain_mask_128).astype(np.uint8)
        brain_clean  = _largest_component(brain_filled)
        brain_smooth = gaussian(brain_clean.astype(np.float32), sigma=3.0)
        verts_b, faces_b, _, _ = marching_cubes(
            brain_smooth, level=0.5, spacing=(1, 1, 1), step_size=2
        )
        _write_obj(
            os.path.join(scan_dir, "brain_surface.obj").replace("\\", "/"),
            verts_b, faces_b,
        )

        # activation surface 
        # Use 90th percentile threshold — top 10 % of activations only.
        cam_thresh = float(np.percentile(cam, 90))
        cam_thresh = max(cam_thresh, 0.25)   # always at least 0.25
        cam_smooth = gaussian(cam.astype(np.float32), sigma=2.0)
        act_mask   = (cam_smooth > cam_thresh).astype(np.uint8)
        act_clean  = _largest_component(act_mask)
        act_smooth = gaussian(act_clean.astype(np.float32), sigma=1.5)
        verts_a, faces_a, _, _ = marching_cubes(
            act_smooth, level=0.5, spacing=(1, 1, 1), step_size=2
        )
        _write_obj(
            os.path.join(scan_dir, "activation_surface.obj").replace("\\", "/"),
            verts_a, faces_a,
        )

        print(f"[predictions] meshes saved: brain {len(verts_b)} verts, activation {len(verts_a)} verts")

    except Exception as exc:  # noqa: BLE001
        print(f"[predictions] mesh generation skipped: {exc}")


# PUBLIC API 

def predict_scan(file_paths: list[str], scan_dir: str) -> dict:
   
    net, tumor_types = load_model()

    # file_paths order from main.py: [t1, t2, flair, t1ce]
    # map to modality names the new model uses
    t1_path, t2_path, flair_path, t1ce_path = file_paths

    modality_paths = {
        "t1":    t1_path,
        "t1c":   t1ce_path,   # new model uses t1c not t1ce
        "t2":    t2_path,
        "flair": flair_path,
    }

    # Preprocess
    image_tensor, mm_tensor, ref_sitk = _build_tensors(modality_paths)
    image_tensor = image_tensor.to(device)
    mm_tensor    = mm_tensor.to(device)

    # Inference
    with torch.no_grad():
        seg_logits, cls_logits = net(image_tensor, mm_tensor)
        cls_probs      = torch.softmax(cls_logits, dim=1).cpu().numpy()[0]
        tumor_type_idx = int(cls_logits.argmax(dim=1).item())
    print(f"[DEBUG] raw cls_logits: {cls_logits.cpu().numpy()}")
    print(f"[DEBUG] cls_probs: {cls_probs}")
    print(f"[DEBUG] tumor_type_idx: {tumor_type_idx}")
    print(f"[DEBUG] tumor_types list: {tumor_types}")

    # If healthy predicted, force mask to zero
    if tumor_type_idx == 0:
        seg_logits = seg_logits.masked_fill(
            torch.ones_like(seg_logits, dtype=torch.bool), -10.0
        )

    prob_map = torch.sigmoid(seg_logits).cpu().numpy()[0, 0]
    mask     = (prob_map > THRESHOLD).astype(np.uint8)

    # Metrics
    tumor_voxels  = int(mask.sum())
    total_voxels  = int(mask.size)
    tumor_percent = round((tumor_voxels / total_voxels) * 100, 2)
    confidence    = float(prob_map[mask == 1].mean()) if tumor_voxels > 0 else 0.0
    tumor_type    = tumor_types[tumor_type_idx]
    type_probs    = {
        tumor_types[i]: round(float(p), 4)
        for i, p in enumerate(cls_probs)
    }

    # Grad-CAM - use classification target class
    cam = _run_gradcam(net, image_tensor, mm_tensor, tumor_type_idx)

    # Save segmentation NIfTI
    if ref_sitk is not None:
        import SimpleITK as sitk_local
        out_itk = sitk_local.GetImageFromArray(mask.astype(np.float32))
        out_itk.SetSpacing(ref_sitk.GetSpacing())
        out_itk.SetOrigin(ref_sitk.GetOrigin())
        out_itk.SetDirection(ref_sitk.GetDirection())
        nii_path = os.path.join(scan_dir, "prediction.nii.gz").replace("\\", "/")
        sitk_local.WriteImage(out_itk, nii_path)
    else:
        nii_path = os.path.join(scan_dir, "prediction.nii.gz").replace("\\", "/")
        nib.save(nib.Nifti1Image(mask.astype(np.uint8), np.eye(4)), nii_path)

    # Get background array for visualization (preprocessed, 128³ space)
    bg_mod = modality_paths.get("t1") or modality_paths.get("flair")
    if bg_mod and os.path.exists(bg_mod):
        bg_arr, _ = _load_modality(bg_mod)
    else:
        bg_arr = np.zeros(TARGET_SHAPE, dtype=np.float32)

    # Shared 1 mm isotropic identity affine - keeps Grad-CAM and T1 viewer in the same space
    affine_1mm = np.diag([1.0, 1.0, 1.0, 1.0])

    # Save Grad-CAM NIfTI in 128^3/1mm space
    cam_nii_path = os.path.join(scan_dir, "gradcam.nii.gz").replace("\\", "/")
    nib.save(nib.Nifti1Image(cam.astype(np.float32), affine_1mm), cam_nii_path)

    # Save preprocessed T1 (128^3/1mm) for the 3D viewer background - aligns with Grad-CAM
    t1_viewer_path = os.path.join(scan_dir, "t1_viewer.nii.gz").replace("\\", "/")
    nib.save(nib.Nifti1Image(bg_arr.astype(np.float32), affine_1mm), t1_viewer_path)

    # Save location map PNG - now 3 panels including Grad-CAM
    map_path = _save_location_map(bg_arr, mask, prob_map, cam, scan_dir)

    # Generate Plotly 3D interactive HTML viewer
    _save_3d_viewer(modality_paths.get("t1"), cam, scan_dir)

    # Generate composite 3D volume (brain + activation in one NIfTI for clean 3D render)
    _save_composite_3d(modality_paths.get("t1"), cam, scan_dir, affine_1mm)

    # Generate 3D surface meshes for the interactive 3D viewer
    _save_meshes(modality_paths.get("t1"), cam, scan_dir)

    return {
        "result":           "Tumor detected" if tumor_voxels > 0 else "No tumor detected",
        "tumor_type":       tumor_type,
        "tumor_type_probs": type_probs,
        "tumor_voxels":     tumor_voxels,
        "tumor_percentage": tumor_percent,
        "confidence":       round(confidence, 4),
        "location_map":     map_path,
        "prediction_nii":   nii_path,
        "gradcam_nii":      cam_nii_path,
    }