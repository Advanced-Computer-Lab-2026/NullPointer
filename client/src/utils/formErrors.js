// Turns the server's validation details ([{ path, message }]) into { fieldName: message }.
// "majors.0" -> "majors", "recommendedSemesters.1.semester" -> "recommendedSemesters", "" -> "_general".
export function getFieldErrors(error) {
  const details = error?.response?.data?.details;
  const errors = {};
  if (!Array.isArray(details)) return errors;
  for (const { path, message } of details) {
    const key = path ? String(path).split('.')[0] : '_general';
    if (!errors[key]) errors[key] = message;
  }
  return errors;
}
