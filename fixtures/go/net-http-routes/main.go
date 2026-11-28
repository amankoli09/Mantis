package main

import "net/http"

func item(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost { http.Error(w, "method", 405); return }
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", item)
	mux.Handle("POST /files/{path...}", http.HandlerFunc(item))
	http.HandleFunc("/health", item)
}
