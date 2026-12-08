import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'

/**
 * One check for every IPC channel: only Prism's own window (its main frame, where the `window.prism`
 * preload runs) may use the shell's channels. Website tabs and Prism's hidden search windows have
 * preloads too, and a compromised page process could send anything its preload can, so they get
 * only the channels made for them (`fromPages`), and each of those checks the sending frame itself.
 *
 * Installed once, before any handler is registered: it wraps ipcMain.handle/on/once.
 */
export function guardIpc(isShell: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean, fromPages: (channel: string) => boolean): void {
  const refuse = (channel: string): void => console.warn(`[ipc] refused ${channel} from a page that isn't Prism's window`)

  const handle = ipcMain.handle.bind(ipcMain)
  const handleOnce = ipcMain.handleOnce.bind(ipcMain)
  type Handler = Parameters<typeof ipcMain.handle>[1]
  const guarded =
    (channel: string, fn: Handler): Handler =>
    (e, ...args) => {
      if (!isShell(e)) {
        refuse(channel)
        throw new Error('Not allowed.')
      }
      return fn(e, ...args)
    }
  ipcMain.handle = (channel, fn) => handle(channel, fromPages(channel) ? fn : guarded(channel, fn))
  ipcMain.handleOnce = (channel, fn) => handleOnce(channel, fromPages(channel) ? fn : guarded(channel, fn))

  type Listener = (e: IpcMainEvent, ...args: any[]) => void
  const listen =
    (channel: string, fn: Listener): Listener =>
    (e, ...args) => {
      if (fromPages(channel) || isShell(e)) return fn(e, ...args)
      refuse(channel)
      e.returnValue = null // a sendSync caller gets an answer instead of hanging
    }
  const on = ipcMain.on.bind(ipcMain)
  const once = ipcMain.once.bind(ipcMain)
  ipcMain.on = ((channel: string, fn: Listener) => on(channel, listen(channel, fn))) as typeof ipcMain.on
  ipcMain.once = ((channel: string, fn: Listener) => once(channel, listen(channel, fn))) as typeof ipcMain.once
}
