import { DevWebSocketServer } from "./websocket-server-config"

type NetworkResponseData = {
  type: "RESPONSE"
  func: string
  serial: number
  result?: unknown
  error?: string
}

type NetworkRequestData = {
  type: "REQUEST"
  func: string
  request?: unknown
}

type NetworkData = NetworkResponseData | NetworkRequestData

type PendingJob = {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
}

export class MauiRelaySocket {
  private static _inst: MauiRelaySocket | null = null
  private socket: WebSocket | null = null
  private isConnected = false
  private connectingPromise: Promise<void> | null = null
  private serial = 1
  private pendingJobs = new Map<number, PendingJob>()

  public static get instance() {
    if (!MauiRelaySocket._inst) {
      MauiRelaySocket._inst = new MauiRelaySocket()
    }
    return MauiRelaySocket._inst
  }

  private constructor() {}

  private async toTextPayload(rawData: MessageEvent["data"]): Promise<string | null> {
    if (typeof rawData === "string") return rawData

    if (rawData instanceof Blob) {
      return await rawData.text()
    }

    if (rawData instanceof ArrayBuffer) {
      return new TextDecoder().decode(new Uint8Array(rawData))
    }

    return null
  }

  private async ensureConnected() {
    if (this.isConnected && this.socket) return
    if (this.connectingPromise) return this.connectingPromise

    this.connectingPromise = new Promise<void>((resolve, reject) => {
      try {
        this.socket = new WebSocket(DevWebSocketServer)
      } catch (error) {
        this.connectingPromise = null
        reject(error)
        return
      }

      this.socket.onopen = () => {
        this.isConnected = true
        this.connectingPromise = null
        resolve()
      }

      this.socket.onclose = () => {
        this.isConnected = false
        this.socket = null
        this.connectingPromise = null
        for (const [, job] of this.pendingJobs.entries()) {
          job.resolve(null)
        }
        this.pendingJobs.clear()
      }

      this.socket.onerror = (error) => {
        if (!this.isConnected) {
          this.connectingPromise = null
          reject(error)
        }
      }

      this.socket.onmessage = async (event) => {
        const rawData = await this.toTextPayload(event.data)
        if (rawData == null) return
        try {
          const parsed = JSON.parse(rawData) as NetworkData
          if (parsed.type === "RESPONSE") {
            const job = this.pendingJobs.get(parsed.serial)
            if (!job) return
            if (parsed.error) {
              job.reject(new Error(parsed.error))
            } else {
              job.resolve(parsed.result ?? null)
            }
            this.pendingJobs.delete(parsed.serial)
            return
          }

          const windowFunc = (window as unknown as Record<string, unknown>)[parsed.func]
          if (typeof windowFunc === "function") {
            const args = Array.isArray(parsed.request) ? parsed.request : [parsed.request]
            ;(windowFunc as (...args: unknown[]) => void)(...args)
          }
        } catch (error) {
          console.error("WebSocket message parse failed", error)
        }
      }
    })

    return this.connectingPromise
  }

  public async bridgeInvokeMethodAsync<T = unknown>(func: string, ...args: unknown[]): Promise<T> {
    await this.ensureConnected()

    const currentSocket = this.socket
    if (!currentSocket) {
      return null as T
    }

    const serial = this.serial++
    const payload = {
      func,
      serial,
      data: JSON.stringify(args),
    }

    return new Promise<T>((resolve, reject) => {
      this.pendingJobs.set(serial, {
        resolve: (value) => resolve(value as T),
        reject,
      })
      try {
        currentSocket.send(JSON.stringify(payload))
      } catch (error) {
        this.pendingJobs.delete(serial)
        reject(error)
      }
    })
  }
}
