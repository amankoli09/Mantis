package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("saved")) }

func main() {
	http.HandleFunc("POST /items", handler)
}
