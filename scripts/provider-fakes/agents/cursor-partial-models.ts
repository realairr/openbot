import { logEntry, serveFakeAcpAgent } from "../acp-agent";

// The catalog lists both models, but a session can answer with a partial model list
// after a slow start. The hidden model is still accepted through session/set_model.
const CATALOG = ["composer-2.5", "gpt-5.6-sol"];
const LISTED = ["gpt-5.6-sol"];

let current = "gpt-5.6-sol";
let fast = "true";
let count = 0;

const configOptions = () => [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: current,
    options: LISTED.map((value) => ({ value, name: value === "composer-2.5" ? "Composer 2.5" : value })),
  },
  {
    id: "fast",
    name: "Fast",
    category: "model_config",
    type: "select",
    currentValue: fast,
    options: [
      { value: "false", name: "Off" },
      { value: "true", name: "On" },
    ],
  },
];

serveFakeAcpAgent({
  initialize: (request, peer) =>
    peer.reply(request, { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [] }),
  "session/new": (request, peer) => {
    count += 1;
    peer.reply(request, {
      sessionId: `s-${process.pid}-${count}`,
      configOptions: configOptions(),
      models: {
        availableModels: CATALOG.map((modelId) => ({ modelId, name: modelId })),
        currentModelId: current,
      },
    });
  },
  "session/set_config_option": (request, peer) => {
    const { configId, value = "" } = request.params;
    logEntry({ method: request.method, configId, value });
    if (configId === "fast") {
      fast = value;
      peer.reply(request, { configOptions: configOptions() });
      return;
    }
    if (configId === "model") {
      if (!LISTED.includes(value)) {
        peer.fail(request, {
          code: -32602,
          message: "Invalid params",
          data: { message: `Invalid model value: ${value}` },
        });
        return;
      }
      current = value;
    }
    peer.reply(request, { configOptions: configOptions() });
  },
  "session/set_model": (request, peer) => {
    const modelId = request.params.modelId ?? "";
    logEntry({ method: request.method, modelId });
    if (!CATALOG.includes(modelId)) {
      peer.fail(request, {
        code: -32602,
        message: "Invalid params",
        data: { message: `Invalid model value: ${modelId}` },
      });
      return;
    }
    current = modelId;
    peer.reply(request, {});
  },
  "session/prompt": (request, peer) => {
    peer.say(request.params.sessionId, `Model: ${current}`);
    peer.reply(request, { stopReason: "end_turn" });
  },
});
