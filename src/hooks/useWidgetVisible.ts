import { useEffect, useState } from 'react';
import { EVENTS, onNative } from '../lib/tauri';

/** Whether the widget window is currently shown (the backend reports every show/hide). */
export function useWidgetVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => onNative<boolean>(EVENTS.widgetVisibility, (v) => setVisible(v === true)), []);
  return visible;
}
