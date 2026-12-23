// Today's date where the person is, as YYYY-MM-DD. toISOString() gives the UTC date, which is still yesterday in India until 05:30.
export function localToday(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
