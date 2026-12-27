import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ConstraintRule } from "../api/client";
import { ConstraintsTable } from "./ConstraintsTable";

const rules: ConstraintRule[] = [
  {
    id: "room-conflict",
    specRule: "R10",
    description: "Конфликт на зала",
    solver: "TIMETABLE",
    level: "HARD",
    weight: 1,
    defaultLevel: "HARD",
    defaultWeight: 1,
  },
  {
    id: "lectures-only-day",
    specRule: "R7",
    description: "Ден само с лекции за група",
    solver: "TIMETABLE",
    level: "SOFT",
    weight: 20,
    defaultLevel: "SOFT",
    defaultWeight: 1,
  },
  {
    id: "sport-last",
    specRule: "R8",
    description: "Спортът не е последното занятие за деня",
    solver: "TIMETABLE",
    level: "OFF",
    weight: 1,
    defaultLevel: "SOFT",
    defaultWeight: 1,
  },
  {
    id: "exam-spread",
    specRule: "E13",
    description: "Изпитите на група са твърде близо един до друг",
    solver: "EXAM",
    level: "SOFT",
    weight: 2,
    defaultLevel: "SOFT",
    defaultWeight: 2,
  },
];

function answer(data: unknown) {
  return Promise.resolve({
    data,
    error: undefined,
    response: new Response(),
  }) as never;
}

describe("ConstraintsTable", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists every rule from the server with its level, weight and description", async () => {
    const get = vi.spyOn(api, "GET").mockReturnValue(answer(rules));
    render(<ConstraintsTable />);

    const hard = await screen.findByRole("table", {
      name: "Задължителни правила",
    });
    expect(within(hard).getByText("Конфликт на зала")).toBeInTheDocument();
    expect(within(hard).getByText("задължително")).toBeInTheDocument();

    const soft = screen.getByRole("table", { name: "Препоръчителни правила" });
    const row = within(soft)
      .getByText("Ден само с лекции за група")
      .closest("tr")!;
    expect(within(row).getByText("20")).toBeInTheDocument();
    expect(within(row).getByText("препоръчително")).toBeInTheDocument();
    expect(
      within(soft).getByText("Изпитите на група са твърде близо един до друг"),
    ).toBeInTheDocument();
    expect(within(soft).getByText("изпити")).toBeInTheDocument();

    expect(screen.getAllByRole("row")).toHaveLength(rules.length + 3); // one head row per group
    expect(get).toHaveBeenCalledWith("/api/constraints");
    expect(
      screen.getByText(/Теглото е цената на едно нарушение/),
    ).toBeInTheDocument();
  });

  it("shows rules that are off as off, with the level they have by default", async () => {
    vi.spyOn(api, "GET").mockReturnValue(answer(rules));
    render(<ConstraintsTable />);

    const off = await screen.findByRole("table", { name: "Изключени правила" });
    const row = within(off)
      .getByText("Спортът не е последното занятие за деня")
      .closest("tr")!;
    expect(within(row).getByText("изключено")).toBeInTheDocument();
    expect(within(row).getByText("–")).toBeInTheDocument();
    expect(
      within(row).getByText("ниво по подразбиране: препоръчително"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: "Задължителни правила" }),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("table", { name: "Препоръчителни правила" }),
      ).queryByText("Спорт", { exact: false }),
    ).toBeNull();
  });

  it("marks only the values that differ from the default", async () => {
    vi.spyOn(api, "GET").mockReturnValue(answer(rules));
    render(<ConstraintsTable />);

    const soft = await screen.findByRole("table", {
      name: "Препоръчителни правила",
    });
    const changed = within(soft)
      .getByText("Ден само с лекции за група")
      .closest("tr")!;
    expect(within(changed).getByText("променено")).toBeInTheDocument();
    expect(
      within(changed).getByText("тегло по подразбиране: 1"),
    ).toBeInTheDocument();
    const same = within(soft)
      .getByText("Изпитите на група са твърде близо един до друг")
      .closest("tr")!;
    expect(within(same).queryByText("променено")).toBeNull();
    expect(screen.getAllByText("променено")).toHaveLength(2);
  });

  it("says that a group is empty and shows why loading failed", async () => {
    vi.spyOn(api, "GET").mockReturnValue(answer(rules.slice(0, 1)));
    const { unmount } = render(<ConstraintsTable />);
    expect(
      await screen.findAllByText("Няма правила с това ниво."),
    ).toHaveLength(2);
    unmount();

    vi.spyOn(api, "GET").mockReturnValue(
      Promise.resolve({
        data: undefined,
        error: { detail: "Сървърът не отговаря" },
        response: new Response(null, { status: 500 }),
      }) as never,
    );
    render(<ConstraintsTable />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Правилата не могат да бъдат заредени: Сървърът не отговаря/,
    );
  });

  it("shows progress while the rules load", () => {
    vi.spyOn(api, "GET").mockReturnValue(new Promise(() => {}) as never);
    render(<ConstraintsTable />);
    expect(
      screen.getByRole("progressbar", { name: "Зареждане на правилата" }),
    ).toBeInTheDocument();
  });
});
