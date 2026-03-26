import type {
  IUSBConnectedPen,
  ReadOfflineStrokesResponse,
  StrokesBySobpDto,
} from "./IUSBConnectedPen"
import { MauiRelaySocket } from "./maui-relay-websocket"
import WebsocketEventHandler, { WebsocketEventName } from "./WebsocketEventHandler"

export class NativeMethods {
  public static async GetAutomationVersion() {
    try {
      return await MauiRelaySocket.instance.bridgeInvokeMethodAsync<string>("GetVersion")
    } catch (error) {
      console.error(error)
      return null
    }
  }

  public static async StartReadingUSBConnections(args: {
    callBackFunc: (args: { devices: IUSBConnectedPen[] }) => void
  }) {
    const { callBackFunc } = args

    WebsocketEventHandler.instance.setEventListener(WebsocketEventName.onUSBConnectedUpdate, (ev) => {
      callBackFunc({ devices: ev.devices ?? [] })
    })

    await MauiRelaySocket.instance.bridgeInvokeMethodAsync("StartReadingUSBConnections")
  }

  public static async StopReadingUSBConnections() {
    WebsocketEventHandler.instance.removeSpecificEventListener(WebsocketEventName.onUSBConnectedUpdate)
    await MauiRelaySocket.instance.bridgeInvokeMethodAsync("StopReadingUSBConnections")
  }

  public static async ReloadPens() {
    await MauiRelaySocket.instance.bridgeInvokeMethodAsync("ReloadPens")
  }

  public static async Exit() {
    await MauiRelaySocket.instance.bridgeInvokeMethodAsync("Exit")
  }

  public static async ReadOfflineStrokes(
    mac: string
  ): Promise<[StrokesBySobpDto[], StrokesBySobpDto[], string[]]> {
    
    const ret = await MauiRelaySocket.instance.bridgeInvokeMethodAsync<string | ReadOfflineStrokesResponse>(
      "ReadOfflineStrokesForDemoApp",
      mac,
    )
    const response = this.parseReadOfflineStrokesResponse(ret)
    if (!response.success) {
      throw new Error(response.error ?? "ReadOfflineStrokes failed")
    }

    return [response.items, response.studentCodeItems, response.fileNames]
  }

  private static tryParseJson(input: string): unknown {
    try {
      return JSON.parse(input)
    } catch {
      return input
    }
  }

  private static unwrapBridgeValue(input: unknown): unknown {
    let current = input

    // Unwrap nested values such as:
    // 1) "{\"__type__\":\"string\",\"__value__\":\"{...}\"}"
    // 2) { "__type__": "string", "__value__": "{...}" }
    for (let i = 0; i < 6; i++) {
      if (typeof current === "string") {
        const parsed = this.tryParseJson(current)
        if (parsed === current) return current
        current = parsed
        continue
      }

      if (current && typeof current === "object") {
        const typed = current as { __type__?: string; __value__?: unknown }
        if (typeof typed.__type__ === "string") {
          if (typed.__type__ === "null" || typed.__type__ === "undefined") return null
          current = typed.__value__
          continue
        }
      }

      return current
    }

    return current
  }

  private static parseReadOfflineStrokesResponse(input: string | ReadOfflineStrokesResponse | null): {
    success: boolean
    error?: string
    items: StrokesBySobpDto[]
    studentCodeItems: StrokesBySobpDto[]
    fileNames: string[]
  } {
    const unwrapped = this.unwrapBridgeValue(input)
    if (unwrapped == null) {
      return { success: false, error: "No response", items: [], studentCodeItems: [], fileNames: [] }
    }

    const parsed = typeof unwrapped === "string" ? this.tryParseJson(unwrapped) : unwrapped
    if (!parsed || typeof parsed !== "object") {
      return { success: false, error: "Invalid response", items: [], studentCodeItems: [], fileNames: [] }
    }

    const obj = parsed as ReadOfflineStrokesResponse
    const success = obj.Success ?? obj.success ?? false
    const error = obj.Error ?? obj.error
    const items = obj.Items ?? obj.items ?? []
    const studentCodeItems = obj.StudentCodeItems ?? obj.studentCodeItems ?? []
    const fileNames = obj.FileNames ?? obj.fileNames ?? []
    return { success, error, items, studentCodeItems, fileNames }
  }
}
