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
