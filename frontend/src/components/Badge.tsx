interface BadgeProps {
  children: React.ReactNode;
  variant?: 'green' | 'red' | 'blue' | 'warn' | 'gray';
}

export function Badge({ children, variant = 'gray' }: BadgeProps) {
  return <span className={`badge badge-${variant}`}>{children}</span>;
}

export function TumorBadge({ result }: { result: string | null }) {
  if (!result) return <Badge variant="gray">Pending</Badge>;
  if (result.toLowerCase().includes('no tumor')) return <Badge variant="green">No Tumor</Badge>;
  return <Badge variant="red">Tumor Detected</Badge>;
}

export function TypeBadge({ type }: { type: string | null }) {
  if (!type || type === 'healthy') return null;
  const map: Record<string, 'red' | 'blue' | 'warn' | 'gray'> = {
    glioma: 'red',
    meningioma: 'blue',
    metastasis: 'warn',
  };
  return (
    <Badge variant={map[type] ?? 'gray'}>
      <span style={{ textTransform: 'capitalize' }}>{type}</span>
    </Badge>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, 'warn' | 'green' | 'red'> = {
    pending: 'warn',
    done: 'green',
    failed: 'red',
  };
  return <Badge variant={map[status] ?? 'gray'}>{status}</Badge>;
}

export function confColor(c: number): string {
  if (c >= 0.8) return 'var(--primary)';
  if (c >= 0.5) return 'var(--warn)';
  return 'var(--danger)';
}
