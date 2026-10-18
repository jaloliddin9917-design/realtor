export function Topbar({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <header className="flex min-h-14 flex-none items-center gap-4 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)] lg:px-6">
      <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight lg:text-xl">{title}</h1>
      <div className="flex-1" />
      {actions}
    </header>
  );
}
