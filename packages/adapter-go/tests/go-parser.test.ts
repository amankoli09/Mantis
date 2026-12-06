import { describe, expect, it } from 'vitest';
import { parseGoFile, parseStructTags } from '../src/go-parser.js';

describe('go-parser', () => {
  it('parses struct tags accurately', () => {
    const tags = parseStructTags('`json:"name,omitempty" validate:"required,min=1" header:"X-Token"`');
    expect(tags.get('json')).toBe('name,omitempty');
    expect(tags.get('validate')).toBe('required,min=1');
    expect(tags.get('header')).toBe('X-Token');
  });

  it('parses structs, fields, functions, methods, and calls from Go source', async () => {
    const code = `
package main

import (
  "net/http"
  "github.com/go-chi/chi/v5"
)

type UserRequest struct {
  Name string \`json:"name" validate:"required"\`
  Token *string \`header:"X-Token"\`
}

func (s *Server) GetUser(w http.ResponseWriter, r *http.Request) {
  if r.Method != http.MethodGet {
    http.Error(w, "not allowed", 405)
    return
  }
}

func main() {
  r := chi.NewRouter()
  r.With(auth).Get("/users/{id}", s.GetUser)
}
`;

    const file = await parseGoFile('main.go', 'main.go', code);
    expect(file.errors).toHaveLength(0);
    expect(file.structs.has('UserRequest')).toBe(true);
    const req = file.structs.get('UserRequest')!;
    expect(req.fields).toHaveLength(2);
    expect(req.fields[0]!.name).toBe('Name');
    expect(req.fields[0]!.tags.get('json')).toBe('name');
    expect(req.fields[0]!.tags.get('validate')).toBe('required');

    expect(file.methods.has('Server.GetUser')).toBe(true);
    const m = file.methods.get('Server.GetUser')!;
    expect(m.checkedMethods).toContain('GET');

    expect(file.assignments).toContainEqual(expect.objectContaining({ name: 'r' }));
    expect(file.calls.length).toBeGreaterThan(0);
  });

  it('captures parse diagnostics on malformed Go files', async () => {
    const broken = `package main
func main() {
  http.HandleFunc("GET /broken", func() {}
}
`;
    const file = await parseGoFile('broken.go', 'broken.go', broken);
    expect(file.errors.length).toBeGreaterThan(0);
    expect(file.errors[0]!.code).toBe('MT-P001');
  });
});
