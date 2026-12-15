export type ActionResult<T = { success: true }> =
  | { data: T; error: null }
  | { data: null; error: { code: string; message: string } };

export function actionOk<T>(data: T): ActionResult<T> {
  return { data, error: null };
}

export function actionErr<T = never>(code: string, message: string): ActionResult<T> {
  return { data: null, error: { code, message } };
}

