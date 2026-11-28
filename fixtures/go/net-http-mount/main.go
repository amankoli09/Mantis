package main

import "net/http"

func users(w http.ResponseWriter, r *http.Request) {}

func main() {
	api := http.NewServeMux()
	api.HandleFunc("GET /users", users)
	root := http.NewServeMux()
	root.Handle("/api/", http.StripPrefix("/api", api))
}
