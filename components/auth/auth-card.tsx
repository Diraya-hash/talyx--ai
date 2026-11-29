// Shared frame for the public auth pages (sign in, forgot, invite, reset).

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 bg-bg">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-8">
          <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-accent to-accent-secondary flex items-center justify-center shadow-glow">
            <span className="text-[15px] font-bold text-white tracking-tight">T</span>
          </div>
          <div className="text-[16px] font-semibold tracking-tight text-fg">TALYX</div>
        </div>
        <div className="rounded-xl border border-bg-border bg-bg-surface p-6 shadow-card">
          <h1 className="text-[15px] font-semibold tracking-tight text-fg">{title}</h1>
          {subtitle && <p className="mt-1 mb-5 text-[12px] text-fg-muted leading-relaxed">{subtitle}</p>}
          {!subtitle && <div className="mb-5" />}
          {children}
        </div>
        {footer && <div className="mt-4 text-[12px] text-fg-muted">{footer}</div>}
      </div>
    </main>
  );
}
