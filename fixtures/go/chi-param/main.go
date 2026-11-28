package main

import "github.com/go-chi/chi/v5"

func main() {
	r := chi.NewRouter()
	r.Get("/items/{id:[0-9]+}", func() {})
}
