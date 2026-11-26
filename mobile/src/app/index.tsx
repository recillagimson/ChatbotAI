import { Redirect } from 'expo-router';

/** The app opens on the Dashboard tab. */
export default function Index() {
  return <Redirect href="/dashboard" />;
}
