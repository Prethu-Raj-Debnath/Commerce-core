export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-muted px-6 py-16">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
