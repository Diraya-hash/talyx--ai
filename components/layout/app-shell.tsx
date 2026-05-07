import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function AppShell({
  title,
  subtitle,
  breadcrumb,
  children,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-bg">
      <Sidebar />
      <div className="lg:pl-60">
        <Topbar title={title} subtitle={subtitle} breadcrumb={breadcrumb} />
        <main className="px-6 lg:px-8 py-6 lg:py-8 max-w-[1500px] mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
