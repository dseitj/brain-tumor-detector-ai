import { useEffect, useRef, useState } from 'react';
import { Niivue } from '@niivue/niivue';

const SLICE_VIEWS = [
  { label: 'Axial',       type: 0 },
  { label: 'Coronal',     type: 1 },
  { label: 'Sagittal',    type: 2 },
  { label: 'Multiplanar', type: 3 },
] as const;

const CAM_CAL_MIN = 0.15;

interface ColormapDef {
  id:          string;
  label:       string;
  niivueName:  string;
  css:         string;
  plotlyScale: [number, string][];
}

const COLORMAP_DEFS: ColormapDef[] = [
  {
    id:         'warm',
    label:      'Warm',
    niivueName: 'warm',
    css:        'linear-gradient(to right,#1a0010,#8b0000,#ff4500,#ffa500,#ffff55)',
    plotlyScale: [
      [0.0, 'rgb(255,120,20)'],
      [0.5, 'rgb(255,200,10)'],
      [1.0, 'rgb(255,255,160)'],
    ],
  },
  {
    id:         'hot',
    label:      'Hot',
    niivueName: 'hot',
    css:        'linear-gradient(to right,#000,#c00000,#ff8c00,#ffffff)',
    plotlyScale: [
      [0.0,  'rgb(30,0,0)'],
      [0.33, 'rgb(200,0,0)'],
      [0.66, 'rgb(255,160,0)'],
      [1.0,  'rgb(255,255,220)'],
    ],
  },
  {
    id:         'plasma',
    label:      'Plasma',
    niivueName: 'plasma',
    css:        'linear-gradient(to right,#0d0887,#7e03a8,#cc4778,#f89441,#f0f921)',
    plotlyScale: [
      [0.0,  'rgb(13,8,135)'],
      [0.25, 'rgb(126,3,168)'],
      [0.5,  'rgb(204,71,120)'],
      [0.75, 'rgb(248,149,64)'],
      [1.0,  'rgb(240,249,33)'],
    ],
  },
  {
    id:         'viridis',
    label:      'Viridis',
    niivueName: 'viridis',
    css:        'linear-gradient(to right,#440154,#31688e,#35b779,#fde725)',
    plotlyScale: [
      [0.0,  'rgb(68,1,84)'],
      [0.33, 'rgb(59,82,139)'],
      [0.66, 'rgb(33,145,140)'],
      [1.0,  'rgb(253,231,37)'],
    ],
  },
  {
    id:         'inferno',
    label:      'Inferno',
    niivueName: 'inferno',
    css:        'linear-gradient(to right,#000004,#57106e,#bc3754,#f98e09,#fcffa4)',
    plotlyScale: [
      [0.0,  'rgb(0,0,4)'],
      [0.25, 'rgb(87,16,110)'],
      [0.5,  'rgb(188,55,84)'],
      [0.75, 'rgb(249,142,9)'],
      [1.0,  'rgb(252,255,164)'],
    ],
  },
  {
    id:         'red',
    label:      'Red',
    niivueName: 'red',
    css:        'linear-gradient(to right,#0a0000,#ff0000)',
    plotlyScale: [
      [0.0, 'rgb(40,0,0)'],
      [0.5, 'rgb(200,0,0)'],
      [1.0, 'rgb(255,100,100)'],
    ],
  },
  {
    id:         'green',
    label:      'Green',
    niivueName: 'green',
    css:        'linear-gradient(to right,#000a00,#00cc00)',
    plotlyScale: [
      [0.0, 'rgb(0,30,0)'],
      [0.5, 'rgb(0,180,0)'],
      [1.0, 'rgb(120,255,120)'],
    ],
  },
];

function injectPostMessageListener(html: string): string {
  const script = `<script>
(function () {
  function applyScale(scale) {
    var gd = document.querySelector('.js-plotly-plot');
    if (!gd || !window.Plotly) return false;
    window.Plotly.restyle(gd, { 'marker.colorscale': [scale] }, [2]);
    return true;
  }
  window.addEventListener('message', function (e) {
    if (!e.data || e.data.type !== 'gradcam-colorscale') return;
    var scale = e.data.scale;
    if (!applyScale(scale)) {
      var tries = 0;
      var iv = setInterval(function () {
        if (applyScale(scale) || ++tries > 20) clearInterval(iv);
      }, 150);
    }
  });
})();
<\/script>`;
  return html.includes('</body>')
    ? html.replace('</body>', script + '</body>')
    : html + script;
}

interface Props {
  gradcamUrl:     string;
  mriUrl?:        string;
  viewerHtmlUrl?: string;
}

export function NiiVueViewer({ gradcamUrl, mriUrl, viewerHtmlUrl }: Props) {
  const canvasRef    = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef    = useRef<HTMLIFrameElement>(null);
  const nvRef        = useRef<Niivue | null>(null);

  const [activeView,  setActiveView]  = useState<number | '3d'>(3);
  const [cmapId,      setCmapId]      = useState('warm');
  const [mountKey,    setMountKey]    = useState(0);
  const [opacity,     setOpacity]     = useState(0.6);
  const [loading,     setLoading]     = useState(true);
  const [cmapLoading, setCmapLoading] = useState(false);
  const [error,       setError]       = useState('');
  const [hasMri,      setHasMri]      = useState(false);
  const [plotlyHtml,  setPlotlyHtml]  = useState('');
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [htmlError,   setHtmlError]   = useState('');

  const is3D      = activeView === '3d';
  const activeDef = COLORMAP_DEFS.find(d => d.id === cmapId) ?? COLORMAP_DEFS[0];

  async function loadSliceVolumes(nv: Niivue, def: ColormapDef, op: number): Promise<boolean> {
    if (mriUrl) {
      try {
        await nv.loadVolumes([
          { url: mriUrl,     colormap: 'gray',         opacity: 1.0 },
          { url: gradcamUrl, colormap: def.niivueName, opacity: op,  cal_min: CAM_CAL_MIN },
        ]);
        if (nv.volumes[1]) { nv.volumes[1].cal_min = CAM_CAL_MIN; nv.updateGLVolume(); }
        return true;
      } catch {}
    }
    await nv.loadVolumes([{ url: gradcamUrl, colormap: def.niivueName, opacity: 1.0, cal_min: CAM_CAL_MIN }]);
    if (nv.volumes[0]) { nv.volumes[0].cal_min = CAM_CAL_MIN; nv.updateGLVolume(); }
    return false;
  }

  function send3DColorscale(def: ColormapDef) {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'gradcam-colorscale', scale: def.plotlyScale }, '*');
  }

  useEffect(() => {
    if (is3D || !gradcamUrl) return;
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    const w = containerRef.current?.clientWidth ?? 660;
    canvas.width  = w;
    canvas.height = Math.round(w * 0.55);

    const nv = new Niivue({
      isColorbar: true, backColor: [0.06, 0.07, 0.11, 1],
      crosshairColor: [1, 1, 0, 0.5], dragMode: 1,
    });
    nvRef.current = nv;
    setLoading(true); setError('');

    nv.attachToCanvas(canvas)
      .then(async () => {
        const ok = await loadSliceVolumes(nv, activeDef, opacity);
        setHasMri(ok);
        nv.setSliceType(typeof activeView === 'number' ? activeView : 3);
        setLoading(false);
        setCmapLoading(false);
      })
      .catch(() => {
        setError('Failed to load NIfTI files. Make sure the backend is running.');
        setLoading(false);
        setCmapLoading(false);
      });

    return () => { nvRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradcamUrl, mriUrl, mountKey, is3D]);

  useEffect(() => {
    if (!is3D || !viewerHtmlUrl || plotlyHtml) return;
    setHtmlLoading(true);
    setHtmlError('');
    fetch(viewerHtmlUrl)
      .then(r => {
        if (!r.ok) throw new Error(`Server returned ${r.status}`);
        return r.text();
      })
      .then(html => { setPlotlyHtml(injectPostMessageListener(html)); setHtmlLoading(false); })
      .catch((e: Error) => {
        setHtmlError(e.message ?? 'Failed to load 3D viewer.');
        setHtmlLoading(false);
      });
  }, [is3D, viewerHtmlUrl, plotlyHtml]);

  function handleIframeLoad() {
    if (cmapId !== 'warm') send3DColorscale(activeDef);
  }

  function changeView(v: number | '3d') {
    setActiveView(v);
    if (v !== '3d' && nvRef.current) {
      nvRef.current.setSliceType(v as number);
    }
  }

  function changeCmap(def: ColormapDef) {
    setCmapId(def.id);
    if (is3D) {
      send3DColorscale(def);
    } else {
      setCmapLoading(true);
      setMountKey(k => k + 1);
    }
  }

  function handleOpacityInput(val: number) {
    setOpacity(val);
  }

  async function handleOpacityCommit(val: number) {
    setOpacity(val);
    const nv = nvRef.current;
    if (!nv || is3D) return;
    const ok = await loadSliceVolumes(nv, activeDef, val);
    setHasMri(ok);
  }

  const btnBase: React.CSSProperties = {
    padding: '5px 10px', borderRadius: 5, border: 'none', cursor: 'pointer',
    fontFamily: 'var(--sans)', fontSize: 12, fontWeight: 500, transition: 'all 0.15s',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{
          display: 'flex', gap: 3, background: 'var(--bg)',
          borderRadius: 8, padding: 3, border: '1px solid var(--border)',
        }}>
          {SLICE_VIEWS.map((v) => (
            <button key={v.type} onClick={() => changeView(v.type)} style={{
              ...btnBase,
              background: activeView === v.type ? 'var(--primary)' : 'transparent',
              color:      activeView === v.type ? '#08090d'        : 'var(--muted)',
            }}>
              {v.label}
            </button>
          ))}
        </div>

        {viewerHtmlUrl && (
          <button onClick={() => changeView('3d')} style={{
            ...btnBase,
            background: is3D ? 'var(--primary)' : 'var(--surface2)',
            color:      is3D ? '#08090d'        : 'var(--text)',
            border: `1px solid ${is3D ? 'transparent' : 'var(--border)'}`,
            display: 'flex', alignItems: 'center', gap: 5,
          }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
            </svg>
            3D Render
          </button>
        )}

        {!is3D && hasMri && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap' }}>Overlay</span>
            <input type="range" min={0} max={1} step={0.05} value={opacity}
              onChange={(e) => handleOpacityInput(parseFloat(e.target.value))}
              onMouseUp={(e) => handleOpacityCommit(parseFloat((e.target as HTMLInputElement).value))}
              onTouchEnd={(e) => handleOpacityCommit(parseFloat((e.target as HTMLInputElement).value))}
              style={{ width: 80, accentColor: 'var(--primary)', cursor: 'pointer' }} />
            <span style={{ fontSize: 11, color: 'var(--muted)', width: 28, textAlign: 'right' }}>
              {Math.round(opacity * 100)}%
            </span>
          </div>
        )}

        {is3D && (
          <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 'auto' }}>
            Drag to rotate · Scroll to zoom · Double-click to reset
          </span>
        )}
      </div>

      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        padding: '8px 10px', borderRadius: 8,
        background: 'var(--surface2)', border: '1px solid var(--border)',
      }}>
        <span style={{
          fontSize: 11, fontWeight: 600, color: 'var(--muted)',
          textTransform: 'uppercase', letterSpacing: '0.06em',
          whiteSpace: 'nowrap', marginRight: 2,
        }}>
          Color
        </span>

        {COLORMAP_DEFS.map((def) => {
          const active = def.id === cmapId;
          return (
            <button
              key={def.id}
              onClick={() => changeCmap(def)}
              disabled={cmapLoading}
              title={def.label}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '4px 8px', borderRadius: 6, cursor: 'pointer',
                fontFamily: 'var(--sans)', fontSize: 12, fontWeight: 500,
                transition: 'all 0.15s',
                background:  active ? 'var(--primary)' : 'transparent',
                color:       active ? '#08090d'        : 'var(--text)',
                border:      active
                  ? '2px solid var(--primary)'
                  : '2px solid transparent',
                outline:     active ? '2px solid rgba(var(--primary-rgb,0,0,0),0.25)' : 'none',
                outlineOffset: 1,
                opacity: cmapLoading && !active ? 0.5 : 1,
              }}
            >
              <span style={{
                display: 'inline-block', width: 32, height: 9,
                borderRadius: 3, flexShrink: 0,
                background: def.css,
                border: '1px solid rgba(255,255,255,0.12)',
              }} />
              {def.label}
            </button>
          );
        })}

        {cmapLoading && (
          <span className="spinner" style={{ width: 14, height: 14, marginLeft: 4 }} />
        )}
      </div>

      {!is3D && (
        <div key={mountKey} ref={containerRef} style={{
          position: 'relative', borderRadius: 10, overflow: 'hidden',
          border: '1px solid var(--border)', background: '#0d0e14', minHeight: 340,
        }}>
          {(loading || cmapLoading) && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 2, background: '#0d0e14',
              display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: 12,
            }}>
              <div className="spinner" style={{ width: 28, height: 28, borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }} />
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                {cmapLoading ? 'Applying colormap…' : 'Loading volumes…'}
              </span>
            </div>
          )}
          {error && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 2, display: 'flex',
              flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 8, padding: 24, textAlign: 'center', color: 'var(--danger)', fontSize: 13,
            }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              {error}
            </div>
          )}
          <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: 'auto' }} />
        </div>
      )}

      {is3D && (
        <div style={{
          position: 'relative', borderRadius: 10, overflow: 'hidden',
          border: '1px solid var(--border)', background: '#08090e', minHeight: 420,
        }}>
          {htmlLoading && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 2, background: '#08090e',
              display: 'flex', flexDirection: 'column', alignItems: 'center',
              justifyContent: 'center', gap: 12,
            }}>
              <div className="spinner" style={{ width: 28, height: 28, borderColor: 'rgba(255,255,255,0.1)', borderTopColor: 'var(--primary)' }} />
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>Building 3D scene…</span>
            </div>
          )}
          {!htmlLoading && htmlError && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 2, display: 'flex',
              flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 10, padding: 24, textAlign: 'center',
            }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth={1.5} strokeLinecap="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <div style={{ fontSize: 13, color: 'var(--danger)' }}>3D scene failed to load</div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{htmlError}</div>
              <button
                className="btn btn-ghost btn-sm"
                style={{ fontSize: 12, marginTop: 4 }}
                onClick={() => { setHtmlError(''); setPlotlyHtml(''); }}
              >
                Retry
              </button>
            </div>
          )}
          {!htmlLoading && !htmlError && !plotlyHtml && (
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 8,
              color: 'var(--muted)', fontSize: 13, padding: 24, textAlign: 'center',
            }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" style={{ opacity: 0.3 }}>
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
              </svg>
              3D viewer not available for this scan — re-upload to generate it.
            </div>
          )}
          {plotlyHtml && (
            <iframe
              ref={iframeRef}
              srcDoc={plotlyHtml}
              onLoad={handleIframeLoad}
              style={{ width: '100%', height: 440, border: 'none', display: 'block' }}
              title="3D Brain Viewer"
              sandbox="allow-scripts"
            />
          )}
        </div>
      )}

      <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.6 }}>
        {is3D
          ? `Brain tissue (gray cloud) with Grad-CAM activation (${activeDef.label} colorscale). Drag to rotate, scroll to zoom, double-click to reset.`
          : hasMri
            ? `Brain MRI (gray) with Grad-CAM overlay (${activeDef.label}). Brighter regions = model focus. Adjust Overlay for transparency.`
            : `Grad-CAM activation map (${activeDef.label}). MRI background unavailable — re-upload to enable.`}
      </div>
    </div>
  );
}
