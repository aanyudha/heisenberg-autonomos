// Isolated application process only. Deny outbound TCP and provider requests.
import net from "node:net";
if (
  process.env.HA_TEST !== "1" ||
  process.env.MT5_ENABLED !== "false" ||
  process.env.OPENAI_API_KEY
)
  throw Error("Unsafe test profile");
delete process.env.OPENAI_API_KEY;
net.Socket.prototype.connect = function () {
  throw Error("Outbound network disabled in tests");
};
globalThis.fetch = async () => {
  throw Error("Provider disabled in tests");
};
// Inject only into the isolated Playwright server. Production has no fixture path.
if (
  process.env.HA_BROWSER === "1" &&
  /^test-\d+$/.test(process.env.HA_RUN_ID ?? "") &&
  /[\\/]dist[\\/]server\.js$/.test(process.argv[1] ?? "")
) {
  const { Bridge } = await import("../dist/bridge.js");
  const end = Math.floor(Date.now() / 3600000) * 3600000;
  Bridge.prototype.historyOffset = () => 0;
  Bridge.prototype.call = async function (op, { frame, from, to } = {}) {
    if (op !== "rates") throw Error("Offline");
    const period =
      { D1: 1440, H4: 240, H1: 60, M30: 30, M15: 15, M5: 5 }[frame] * 60000;
    const rows = [];
    for (
      let at = Math.ceil(from / period) * period;
      at < to && at + period <= end;
      at += period
    ) {
      const x = at / period;
      const open = 1.1 + Math.sin(x / 23) * 0.002;
      const close = open + Math.sin(x * 7.51) * 0.001;
      rows.push(
        [at, open, open + 0.0011, open - 0.0011, close].map((v, i) =>
          i ? Number(v.toFixed(5)) : v,
        ),
      );
    }
    return rows;
  };
}
