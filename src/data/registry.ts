import type { Question } from "@/types/quiz";

type PackageLoader = () => Promise<{ default: Question[] }>;

const PACKAGE_LOADERS: Record<string, PackageLoader> = {
  "literary-arts-10-pkg-01": () =>
    import("./questions/literary-arts-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-02": () =>
    import("./questions/literary-arts-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-03": () =>
    import("./questions/literary-arts-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-04": () =>
    import("./questions/literary-arts-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-05": () =>
    import("./questions/literary-arts-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-06": () =>
    import("./questions/literary-arts-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-07": () =>
    import("./questions/literary-arts-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-08": () =>
    import("./questions/literary-arts-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-09": () =>
    import("./questions/literary-arts-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-10-pkg-10": () =>
    import("./questions/literary-arts-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-01": () =>
    import("./questions/literary-arts-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-02": () =>
    import("./questions/literary-arts-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-03": () =>
    import("./questions/literary-arts-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-04": () =>
    import("./questions/literary-arts-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-05": () =>
    import("./questions/literary-arts-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-06": () =>
    import("./questions/literary-arts-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-07": () =>
    import("./questions/literary-arts-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-08": () =>
    import("./questions/literary-arts-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-09": () =>
    import("./questions/literary-arts-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-11-pkg-10": () =>
    import("./questions/literary-arts-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-01": () =>
    import("./questions/literary-arts-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-02": () =>
    import("./questions/literary-arts-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-03": () =>
    import("./questions/literary-arts-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-04": () =>
    import("./questions/literary-arts-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-05": () =>
    import("./questions/literary-arts-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-06": () =>
    import("./questions/literary-arts-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-07": () =>
    import("./questions/literary-arts-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-08": () =>
    import("./questions/literary-arts-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-09": () =>
    import("./questions/literary-arts-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "literary-arts-12-pkg-10": () =>
    import("./questions/literary-arts-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-01": () =>
    import("./questions/math-stats-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-02": () =>
    import("./questions/math-stats-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-03": () =>
    import("./questions/math-stats-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-04": () =>
    import("./questions/math-stats-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-05": () =>
    import("./questions/math-stats-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-06": () =>
    import("./questions/math-stats-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-07": () =>
    import("./questions/math-stats-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-08": () =>
    import("./questions/math-stats-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-09": () =>
    import("./questions/math-stats-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-10-pkg-10": () =>
    import("./questions/math-stats-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-01": () =>
    import("./questions/math-stats-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-02": () =>
    import("./questions/math-stats-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-03": () =>
    import("./questions/math-stats-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-04": () =>
    import("./questions/math-stats-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-05": () =>
    import("./questions/math-stats-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-06": () =>
    import("./questions/math-stats-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-07": () =>
    import("./questions/math-stats-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-08": () =>
    import("./questions/math-stats-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-09": () =>
    import("./questions/math-stats-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-11-pkg-10": () =>
    import("./questions/math-stats-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-01": () =>
    import("./questions/math-stats-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-02": () =>
    import("./questions/math-stats-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-03": () =>
    import("./questions/math-stats-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-04": () =>
    import("./questions/math-stats-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-05": () =>
    import("./questions/math-stats-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-06": () =>
    import("./questions/math-stats-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-07": () =>
    import("./questions/math-stats-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-08": () =>
    import("./questions/math-stats-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-09": () =>
    import("./questions/math-stats-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "math-stats-12-pkg-10": () =>
    import("./questions/math-stats-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-01": () =>
    import("./questions/arabic-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-02": () =>
    import("./questions/arabic-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-03": () =>
    import("./questions/arabic-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-04": () =>
    import("./questions/arabic-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-05": () =>
    import("./questions/arabic-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-06": () =>
    import("./questions/arabic-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-07": () =>
    import("./questions/arabic-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-08": () =>
    import("./questions/arabic-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-09": () =>
    import("./questions/arabic-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-10-pkg-10": () =>
    import("./questions/arabic-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-01": () =>
    import("./questions/arabic-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-02": () =>
    import("./questions/arabic-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-03": () =>
    import("./questions/arabic-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-04": () =>
    import("./questions/arabic-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-05": () =>
    import("./questions/arabic-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-06": () =>
    import("./questions/arabic-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-07": () =>
    import("./questions/arabic-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-08": () =>
    import("./questions/arabic-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-09": () =>
    import("./questions/arabic-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-11-pkg-10": () =>
    import("./questions/arabic-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-01": () =>
    import("./questions/arabic-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-02": () =>
    import("./questions/arabic-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-03": () =>
    import("./questions/arabic-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-04": () =>
    import("./questions/arabic-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-05": () =>
    import("./questions/arabic-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-06": () =>
    import("./questions/arabic-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-07": () =>
    import("./questions/arabic-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-08": () =>
    import("./questions/arabic-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-09": () =>
    import("./questions/arabic-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "arabic-12-pkg-10": () =>
    import("./questions/arabic-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-01": () =>
    import("./questions/history-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-02": () =>
    import("./questions/history-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-03": () =>
    import("./questions/history-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-04": () =>
    import("./questions/history-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-05": () =>
    import("./questions/history-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-06": () =>
    import("./questions/history-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-07": () =>
    import("./questions/history-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-08": () =>
    import("./questions/history-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-09": () =>
    import("./questions/history-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "history-10-pkg-10": () =>
    import("./questions/history-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-01": () =>
    import("./questions/history-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-02": () =>
    import("./questions/history-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-03": () =>
    import("./questions/history-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-04": () =>
    import("./questions/history-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-05": () =>
    import("./questions/history-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-06": () =>
    import("./questions/history-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-07": () =>
    import("./questions/history-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-08": () =>
    import("./questions/history-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-09": () =>
    import("./questions/history-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "history-11-pkg-10": () =>
    import("./questions/history-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-01": () =>
    import("./questions/history-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-02": () =>
    import("./questions/history-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-03": () =>
    import("./questions/history-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-04": () =>
    import("./questions/history-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-05": () =>
    import("./questions/history-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-06": () =>
    import("./questions/history-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-07": () =>
    import("./questions/history-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-08": () =>
    import("./questions/history-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-09": () =>
    import("./questions/history-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "history-12-pkg-10": () =>
    import("./questions/history-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-01": () =>
    import("./questions/geography-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-02": () =>
    import("./questions/geography-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-03": () =>
    import("./questions/geography-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-04": () =>
    import("./questions/geography-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-05": () =>
    import("./questions/geography-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-06": () =>
    import("./questions/geography-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-07": () =>
    import("./questions/geography-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-08": () =>
    import("./questions/geography-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-09": () =>
    import("./questions/geography-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "geography-10-pkg-10": () =>
    import("./questions/geography-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-01": () =>
    import("./questions/geography-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-02": () =>
    import("./questions/geography-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-03": () =>
    import("./questions/geography-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-04": () =>
    import("./questions/geography-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-05": () =>
    import("./questions/geography-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-06": () =>
    import("./questions/geography-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-07": () =>
    import("./questions/geography-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-08": () =>
    import("./questions/geography-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-09": () =>
    import("./questions/geography-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "geography-11-pkg-10": () =>
    import("./questions/geography-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-01": () =>
    import("./questions/geography-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-02": () =>
    import("./questions/geography-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-03": () =>
    import("./questions/geography-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-04": () =>
    import("./questions/geography-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-05": () =>
    import("./questions/geography-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-06": () =>
    import("./questions/geography-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-07": () =>
    import("./questions/geography-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-08": () =>
    import("./questions/geography-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-09": () =>
    import("./questions/geography-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "geography-12-pkg-10": () =>
    import("./questions/geography-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-01": () =>
    import("./questions/sociology-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-02": () =>
    import("./questions/sociology-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-03": () =>
    import("./questions/sociology-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-04": () =>
    import("./questions/sociology-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-05": () =>
    import("./questions/sociology-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-06": () =>
    import("./questions/sociology-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-07": () =>
    import("./questions/sociology-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-08": () =>
    import("./questions/sociology-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-09": () =>
    import("./questions/sociology-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-10-pkg-10": () =>
    import("./questions/sociology-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-01": () =>
    import("./questions/sociology-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-02": () =>
    import("./questions/sociology-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-03": () =>
    import("./questions/sociology-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-04": () =>
    import("./questions/sociology-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-05": () =>
    import("./questions/sociology-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-06": () =>
    import("./questions/sociology-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-07": () =>
    import("./questions/sociology-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-08": () =>
    import("./questions/sociology-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-09": () =>
    import("./questions/sociology-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-11-pkg-10": () =>
    import("./questions/sociology-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-01": () =>
    import("./questions/sociology-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-02": () =>
    import("./questions/sociology-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-03": () =>
    import("./questions/sociology-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-04": () =>
    import("./questions/sociology-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-05": () =>
    import("./questions/sociology-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-06": () =>
    import("./questions/sociology-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-07": () =>
    import("./questions/sociology-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-08": () =>
    import("./questions/sociology-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-09": () =>
    import("./questions/sociology-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "sociology-12-pkg-10": () =>
    import("./questions/sociology-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-01": () =>
    import("./questions/logic-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-02": () =>
    import("./questions/logic-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-03": () =>
    import("./questions/logic-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-04": () =>
    import("./questions/logic-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-05": () =>
    import("./questions/logic-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-06": () =>
    import("./questions/logic-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-07": () =>
    import("./questions/logic-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-08": () =>
    import("./questions/logic-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-09": () =>
    import("./questions/logic-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "logic-10-pkg-10": () =>
    import("./questions/logic-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-01": () =>
    import("./questions/philosophy-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-02": () =>
    import("./questions/philosophy-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-03": () =>
    import("./questions/philosophy-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-04": () =>
    import("./questions/philosophy-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-05": () =>
    import("./questions/philosophy-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-06": () =>
    import("./questions/philosophy-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-07": () =>
    import("./questions/philosophy-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-08": () =>
    import("./questions/philosophy-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-09": () =>
    import("./questions/philosophy-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-11-pkg-10": () =>
    import("./questions/philosophy-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-01": () =>
    import("./questions/philosophy-12-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-02": () =>
    import("./questions/philosophy-12-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-03": () =>
    import("./questions/philosophy-12-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-04": () =>
    import("./questions/philosophy-12-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-05": () =>
    import("./questions/philosophy-12-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-06": () =>
    import("./questions/philosophy-12-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-07": () =>
    import("./questions/philosophy-12-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-08": () =>
    import("./questions/philosophy-12-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-09": () =>
    import("./questions/philosophy-12-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "philosophy-12-pkg-10": () =>
    import("./questions/philosophy-12-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-01": () =>
    import("./questions/economics-10-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-02": () =>
    import("./questions/economics-10-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-03": () =>
    import("./questions/economics-10-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-04": () =>
    import("./questions/economics-10-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-05": () =>
    import("./questions/economics-10-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-06": () =>
    import("./questions/economics-10-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-07": () =>
    import("./questions/economics-10-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-08": () =>
    import("./questions/economics-10-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-09": () =>
    import("./questions/economics-10-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "economics-10-pkg-10": () =>
    import("./questions/economics-10-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-01": () =>
    import("./questions/psychology-11-pkg-01.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-02": () =>
    import("./questions/psychology-11-pkg-02.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-03": () =>
    import("./questions/psychology-11-pkg-03.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-04": () =>
    import("./questions/psychology-11-pkg-04.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-05": () =>
    import("./questions/psychology-11-pkg-05.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-06": () =>
    import("./questions/psychology-11-pkg-06.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-07": () =>
    import("./questions/psychology-11-pkg-07.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-08": () =>
    import("./questions/psychology-11-pkg-08.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-09": () =>
    import("./questions/psychology-11-pkg-09.json") as unknown as Promise<{ default: Question[] }>,
  "psychology-11-pkg-10": () =>
    import("./questions/psychology-11-pkg-10.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1404": () =>
    import("./questions/konkur-1404.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1404-s2": () =>
    import("./questions/konkur-1404-s2.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1403": () =>
    import("./questions/konkur-1403.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1403-s2": () =>
    import("./questions/konkur-1403-s2.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1402": () =>
    import("./questions/konkur-1402.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1402-s2": () =>
    import("./questions/konkur-1402-s2.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1401": () =>
    import("./questions/konkur-1401.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1400": () =>
    import("./questions/konkur-1400.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1399": () =>
    import("./questions/konkur-1399.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1398": () =>
    import("./questions/konkur-1398.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1397": () =>
    import("./questions/konkur-1397.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1396": () =>
    import("./questions/konkur-1396.json") as unknown as Promise<{ default: Question[] }>,
  "konkur-1395": () =>
    import("./questions/konkur-1395.json") as unknown as Promise<{ default: Question[] }>,
};

export function getRegisteredPackageIds(): string[] {
  return Object.keys(PACKAGE_LOADERS);
}

export function hasPackageQuestions(packageId: string): boolean {
  return packageId in PACKAGE_LOADERS;
}

export async function loadPackageQuestions(
  packageId: string
): Promise<Question[] | null> {
  const loader = PACKAGE_LOADERS[packageId];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}
