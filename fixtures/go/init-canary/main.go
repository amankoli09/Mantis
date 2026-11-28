package main

import "net/http"

func init() { panic("scanner must not run this") }

func main() {
	http.HandleFunc("GET /safe", func(w http.ResponseWriter, r *http.Request) {})
}
