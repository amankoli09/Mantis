package main

import "net/http"

func main() {
	path := "/dynamic"
	http.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {})
}
