package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) {}

func main() {
	http.HandleFunc("GET /public", handler)
}
