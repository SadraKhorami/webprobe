import { chromium, type Browser } from "playwright";

export class ChromiumPool {
  private browser: Browser | undefined;
  private launching: Promise<Browser> | undefined;
  constructor(private readonly proxyServer?: string) {}

  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    this.launching ??= chromium
      .launch({
        ...(this.proxyServer ? { proxy: { server: this.proxyServer } } : {}),
        args: [
          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
          ...(this.proxyServer ? ["--proxy-bypass-list=<-loopback>"] : []),
        ],
      })
      .then((browser) => {
        this.browser = browser;
        browser.on("disconnected", () => {
          this.browser = undefined;
        });
        return browser;
      })
      .finally(() => {
        this.launching = undefined;
      });
    return this.launching;
  }
  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = undefined;
  }
}
