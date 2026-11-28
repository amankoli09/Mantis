package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) }

func main() {
	http.HandleFunc("GET /items", handler)
}
