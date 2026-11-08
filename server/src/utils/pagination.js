// One way to page every list, search and filter endpoint. The reply is { items, meta: { page, limit, total, pages } }.
//   const { page, limit, skip } = parsePage(req.query);
//   const { items, meta } = await paginate(Model, filter, { page, limit, sort: { createdAt: -1 }, populate: 'student' });
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

const toPositiveInt = (value, fallback) => {
  const number = Number.parseInt(value, 10);
  return Number.isInteger(number) && number > 0 ? number : fallback;
};

// Reads ?page= and ?limit= from a query object. Bad or missing values fall back to page 1 and the default limit.
export function parsePage(query = {}, { defaultLimit = DEFAULT_LIMIT, maxLimit = MAX_LIMIT } = {}) {
  const page = toPositiveInt(query.page, 1);
  const limit = Math.min(toPositiveInt(query.limit, defaultLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

export const buildMeta = ({ page, limit, total }) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

// Runs the page query and the count together. `options`: page, limit, sort, select, populate, lean (default true).
export async function paginate(
  Model,
  filter = {},
  { page = 1, limit = DEFAULT_LIMIT, sort, select, populate, lean = true } = {},
) {
  let query = Model.find(filter);
  if (sort) query = query.sort(sort);
  if (select) query = query.select(select);
  if (populate) query = query.populate(populate);
  query = query.skip((page - 1) * limit).limit(limit);
  if (lean) query = query.lean();

  const [items, total] = await Promise.all([query, Model.countDocuments(filter)]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
