import { redirect } from 'next/navigation';

/** The app starts at the signed-in home; the proxy sends visitors without a session to /signin. */
export default function RootPage() {
  redirect('/home');
}
