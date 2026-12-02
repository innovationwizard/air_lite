import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth/server';
import { isAuthorized, CAN_EDIT_COMPRAS_INTERNACIONALES, CAN_VIEW_COMPRAS_INTERNACIONALES, getDefaultPage } from '@/lib/auth/roles';
import { SemanaClient } from './SemanaClient';

export const dynamic = 'force-dynamic';

export default async function SemanaPage() {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (!isAuthorized(user.role, CAN_VIEW_COMPRAS_INTERNACIONALES)) redirect(getDefaultPage(user.role));
  return <SemanaClient soloLectura={!isAuthorized(user.role, CAN_EDIT_COMPRAS_INTERNACIONALES)} />;
}
