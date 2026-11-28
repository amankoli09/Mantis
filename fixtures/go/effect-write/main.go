package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) { database.Create("item"); _, _ = w.Write([]byte("saved")) }

func main() {
	http.HandleFunc("POST /items", handler)
}
