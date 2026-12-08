// Gantt plugin entry. The host calls activate(port) with the plugin's MessagePort.
import { mountGantt } from "./app.js";
import { connect } from "../../../shared/rpc.js";

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello();
  await mountGantt({ client, hello });
}
