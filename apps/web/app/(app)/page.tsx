import { redirect } from 'next/navigation';

export default function AppRootPage() {
  redirect('/rooms/void');
}
