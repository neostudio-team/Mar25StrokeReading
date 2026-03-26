import type { IUSBConnectedPen } from "./IUSBConnectedPen"

export const WebsocketEventName = {
  onUSBConnectedUpdate: "onUSBConnectedUpdate",
} as const

type WebsocketEventNameType = (typeof WebsocketEventName)[keyof typeof WebsocketEventName]

type USBConnectedUpdatePayload = {
  eventName: typeof WebsocketEventName.onUSBConnectedUpdate
  devices?: IUSBConnectedPen[]
}

declare global {
  interface Window {
    onUSBConnectedUpdate?: (arg: string) => void
  }
}

class WebsocketEventHandler {
  private static _inst: WebsocketEventHandler | null = null
  private usbConnectedListeners = new Set<(ev: USBConnectedUpdatePayload) => void>()

  public static get instance() {
    if (!WebsocketEventHandler._inst) {
      WebsocketEventHandler._inst = new WebsocketEventHandler()
    }
    return WebsocketEventHandler._inst
  }

  private constructor() {
    window.onUSBConnectedUpdate = (arg: string) => {
      let devices: IUSBConnectedPen[] | undefined
      try {
        const parsed = JSON.parse(arg) as unknown
        if (Array.isArray(parsed)) {
          devices = parsed as IUSBConnectedPen[]
        } else if (parsed && typeof parsed === "object") {
          const record = parsed as Record<string, unknown>
          devices = Array.isArray(record.devices) ? (record.devices as IUSBConnectedPen[]) : undefined
        }
      } catch (error) {
        console.error("onUSBConnectedUpdate JSON parse failed", error)
      }

      for (const listener of this.usbConnectedListeners) {
        listener({
          eventName: WebsocketEventName.onUSBConnectedUpdate,
          devices,
        })
      }
    }
  }

  public setEventListener(
    eventName: WebsocketEventNameType,
    listener: (ev: USBConnectedUpdatePayload) => void,
  ) {
    if (eventName !== WebsocketEventName.onUSBConnectedUpdate) return
    this.usbConnectedListeners.clear()
    this.usbConnectedListeners.add(listener)
  }

  public removeSpecificEventListener(eventName: WebsocketEventNameType) {
    if (eventName !== WebsocketEventName.onUSBConnectedUpdate) return
    this.usbConnectedListeners.clear()
  }
}

export default WebsocketEventHandler
