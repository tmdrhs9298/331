import { flushStorage } from './storage';
import { native } from './tauri';

/** Write any pending changes, then exit the app. */
export async function requestQuit() {
  try {
    await flushStorage();
  } finally {
    await native.quitApp();
  }
}
