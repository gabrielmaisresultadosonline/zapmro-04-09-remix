import { describe, expect, it } from "bun:test";
import { moveFlowById, moveFlowToPosition, orderFlowsByPreference } from "../../../src/lib/flowBarOrder";

const flows = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

describe("ordem dos botões de fluxo", () => {
  it("usa a posição salva e mantém fluxos novos no fim", () => {
    expect(orderFlowsByPreference(flows, ["c", "a"]).map(flow => flow.id)).toEqual(["c", "a", "b", "d"]);
  });

  it("move um fluxo diretamente para o número digitado", () => {
    expect(moveFlowToPosition(["a", "b", "c", "d"], 0, 3)).toEqual(["b", "c", "d", "a"]);
    expect(moveFlowToPosition(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });

  it("move o fluxo arrastado para a posição em que foi solto", () => {
    expect(moveFlowById(["a", "b", "c", "d"], "b", "d")).toEqual(["a", "c", "d", "b"]);
  });

  it("não altera a ordem para posições fora da lista", () => {
    expect(moveFlowToPosition(["a", "b", "c"], 0, 3)).toEqual(["a", "b", "c"]);
    expect(moveFlowById(["a", "b", "c"], "ausente", "b")).toEqual(["a", "b", "c"]);
  });
});
