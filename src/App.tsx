import { Widget } from './components/Widget';
import { useHydrated } from './hooks/useHydrated';

export function App() {
  // Render nothing until saved settings/notes are loaded; the window is still hidden then.
  const hydrated = useHydrated();
  return hydrated ? <Widget /> : null;
}
