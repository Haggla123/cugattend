import { redirect } from 'next/navigation';

export default function LecturerHistoryRedirect() {
  redirect('/lecturer/records');
}
