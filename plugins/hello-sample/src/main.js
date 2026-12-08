// Minimal plugin: greets in the language the host reports. No network, no HTML strings.
// The host calls activate(port) once, with the MessagePort of this plugin.
import { connect } from "../../../shared/rpc.js";

export async function activate(port) {
  const host = connect(port);
  const hello = await host.hello();
  const el = document.createElement("p");
  el.textContent = hello.locale && hello.locale.startsWith("ko") ? "안녕하세요, Postapad!" : "Hello, Postapad!";
  document.body.append(el);
}
