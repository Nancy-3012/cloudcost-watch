import { HttpError } from '../utils/httpError.js';

// validate({ body, query, params }) with zod schemas.
// Parsed (and coerced) values go on req.validated, because Express 5 makes
// req.query read-only.
export function validate(schemas) {
  return (req, res, next) => {
    const validated = {};
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          details.push({ in: part, path: issue.path.join('.'), message: issue.message });
        }
      }
    }
    if (details.length > 0) return next(new HttpError(400, 'Invalid request', details));
    req.validated = validated;
    next();
  };
}
