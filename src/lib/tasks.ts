/**
 * Gerações de imagem demoram de 20s a 2min e vários clientes MCP desistem antes
 * disso. A tarefa segue no processo e quem chamou recebe "em andamento" depois de
 * uma espera curta. A chave também impede pagar duas vezes pelo mesmo pedido.
 */

type Task = {
  label: string;
  startedAt: number;
  promise: Promise<unknown>;
  state: "running" | "done" | "failed";
  error: string | null;
};

const globalForTasks = globalThis as unknown as { __studioTasks?: Map<string, Task> };
const tasks = (globalForTasks.__studioTasks ??= new Map<string, Task>());

export type TaskOutcome<T> = { state: "done"; result: T } | { state: "running" };

export async function runTask<T>(
  key: string,
  label: string,
  fn: () => Promise<T>,
  graceMs: number,
): Promise<TaskOutcome<T>> {
  let task = tasks.get(key);
  if (!task || task.state !== "running") {
    const created: Task = {
      label,
      startedAt: Date.now(),
      promise: Promise.resolve(),
      state: "running",
      error: null,
    };
    created.promise = fn().then(
      (value) => {
        created.state = "done";
        return value;
      },
      (e) => {
        created.state = "failed";
        created.error = e instanceof Error ? e.message : String(e);
        throw e;
      },
    );
    // a falha fica guardada na tarefa; sem isto o Node acusaria rejeição não tratada
    created.promise.catch(() => {});
    tasks.set(key, created);
    task = created;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), graceMs);
  });
  try {
    const winner = await Promise.race([task.promise, timeout]);
    if (winner === "timeout") return { state: "running" };
    return { state: "done", result: winner as T };
  } finally {
    clearTimeout(timer);
  }
}

export function taskStatus(key: string) {
  const task = tasks.get(key);
  if (!task) return null;
  return {
    label: task.label,
    state: task.state,
    error: task.error,
    seconds: Math.round((Date.now() - task.startedAt) / 1000),
  };
}
