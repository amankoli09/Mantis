export async function importedHandler(request) {
  return { name: request.body.name, query: request.query.limit };
}
