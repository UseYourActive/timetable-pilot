import {
  Alert,
  Chip,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import {
  api,
  unwrap,
  type ConstraintLevel,
  type ConstraintRule,
} from "../api/client";
import { describeError } from "../lib/errors";
import { CardProgress } from "./CardProgress";

const LEVELS: { level: ConstraintLevel; title: string; name: string }[] = [
  { level: "HARD", title: "Задължителни правила", name: "задължително" },
  { level: "SOFT", title: "Препоръчителни правила", name: "препоръчително" },
  { level: "OFF", title: "Изключени правила", name: "изключено" },
];

const SOLVERS: Record<ConstraintRule["solver"], string> = {
  TIMETABLE: "седмичен разпис",
  EXAM: "изпити",
};

function levelName(level: ConstraintLevel) {
  return LEVELS.find((l) => l.level === level)?.name ?? level;
}

/** What differs from the default of the code, in words; empty when the rule keeps its default. */
function changes(rule: ConstraintRule): string[] {
  const out: string[] = [];
  if (rule.level !== rule.defaultLevel)
    out.push(`ниво по подразбиране: ${levelName(rule.defaultLevel)}`);
  if (rule.weight !== rule.defaultWeight)
    out.push(`тегло по подразбиране: ${rule.defaultWeight}`);
  return out;
}

/** The rules of one level. */
export function ConstraintsGroup({
  title,
  rules,
}: {
  title: string;
  rules: ConstraintRule[];
}) {
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle1" component="h3">
        {title} ({rules.length})
      </Typography>
      {rules.length === 0 ? (
        <Alert severity="info">
          Няма правила с това ниво; ниво се задава в timetable.constraints в
          конфигурационния файл.
        </Alert>
      ) : (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table aria-label={title}>
            <TableHead>
              <TableRow>
                <TableCell>Правило</TableCell>
                <TableCell>Описание</TableCell>
                <TableCell>За</TableCell>
                <TableCell>Ниво</TableCell>
                <TableCell align="right">Тегло</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rules.map((rule) => {
                const changed = changes(rule);
                return (
                  <TableRow key={rule.id}>
                    <TableCell>
                      {rule.specRule}
                      <Typography
                        variant="caption"
                        component="div"
                        color="text.secondary"
                      >
                        {rule.id}
                      </Typography>
                    </TableCell>
                    <TableCell>{rule.description}</TableCell>
                    <TableCell>{SOLVERS[rule.solver]}</TableCell>
                    <TableCell>{levelName(rule.level)}</TableCell>
                    <TableCell align="right">
                      {rule.level === "OFF" ? "–" : rule.weight}
                      {changed.length > 0 && (
                        <Stack
                          spacing={0.5}
                          sx={{ alignItems: "flex-end", mt: 0.5 }}
                        >
                          <Chip size="small" color="info" label="променено" />
                          <Typography variant="caption" color="text.secondary">
                            {changed.join("; ")}
                          </Typography>
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
}

/**
 * The planning rules as set under timetable.constraints in the configuration file (F3), read-only:
 * grouped by level, with a mark on the values that differ from the default.
 */
export function ConstraintsTable() {
  const [rules, setRules] = useState<ConstraintRule[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    api
      .GET("/api/constraints")
      .then((r) => setRules(unwrap(r)))
      .catch((e: unknown) => setError(describeError(e)));
  }, []);

  const groups = useMemo(
    () =>
      LEVELS.map((l) => ({
        ...l,
        rules: (rules ?? []).filter((r) => r.level === l.level),
      })),
    [rules],
  );

  return (
    <Stack spacing={2}>
      <Typography variant="h6" component="h2">
        Правила на планирането
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640 }}>
        Теглото е цената на едно нарушение спрямо другите правила от същото
        ниво: нарушено задължително правило прави разписа невалиден, а
        препоръчителните само намаляват качеството му. Нивата и теглата се
        задават в конфигурационния файл (timetable.constraints) и тук само се
        показват.
      </Typography>
      {error && (
        <Alert severity="error">
          Правилата не могат да бъдат заредени. {error}
        </Alert>
      )}
      {!rules && !error && <CardProgress label="Зареждане на правилата" />}
      {rules?.length === 0 && (
        <Alert severity="info">
          Сървърът не върна правила. Проверете timetable.constraints в
          конфигурационния файл и рестартирайте сървъра.
        </Alert>
      )}
      {rules &&
        rules.length > 0 &&
        groups.map((g) => (
          <ConstraintsGroup key={g.level} title={g.title} rules={g.rules} />
        ))}
    </Stack>
  );
}
