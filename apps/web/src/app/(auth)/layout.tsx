import { Brand } from '@/components/Brand';

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <Brand href="/signin" />
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
