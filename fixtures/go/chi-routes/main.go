package main

import "github.com/go-chi/chi/v5"

func main() {
	r := chi.NewRouter()
	r.Route("/api", func(r chi.Router) { r.Get("/users/{id}", func() {}) })
}
