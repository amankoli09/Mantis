package main

import "net/http"

func main() {
	http.HandleFunc("GET /broken", func(w http.ResponseWriter, r *http.Request) {}
}
