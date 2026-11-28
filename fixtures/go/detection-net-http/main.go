package main

import "net/http"

func main() {
	http.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {})
}
