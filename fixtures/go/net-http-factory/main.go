package main

import "net/http"

func makeHandler() http.HandlerFunc { return func(w http.ResponseWriter, r *http.Request) {} }

func main() {
	http.Handle("GET /factory", makeHandler())
}
