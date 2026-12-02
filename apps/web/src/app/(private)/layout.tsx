import { AppNav } from '@/components/AppNav';
import { Brand } from '@/components/Brand';
import { SignOutButton } from '@/features/auth/components/SignOutButton';

/** Header and menu shared by every signed-in page. */
export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-4 px-6">
          <Brand href="/home" compact />
          <AppNav />
          <div className="ml-auto">
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 p-6">{children}</main>
    </div>
  );
}
