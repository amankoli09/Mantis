package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	_, _ = w.Write([]byte(q))
}

func main() {
	http.HandleFunc("GET /search", handler)
}
