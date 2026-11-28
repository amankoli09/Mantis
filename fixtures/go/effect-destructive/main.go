package main

import "net/http"

func handler(w http.ResponseWriter, r *http.Request) { database.Delete("item"); _, _ = w.Write([]byte("deleted")) }

func main() {
	http.HandleFunc("DELETE /items/{id}", handler)
}
