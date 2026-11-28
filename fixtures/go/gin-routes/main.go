package main

import "github.com/gin-gonic/gin"

func users(c *gin.Context) {}

func main() {
	r := gin.Default()
	api := r.Group("/api")
	v1 := api.Group("/v1")
	v1.GET("/users/:id", users)
	v1.Any("/ping", users)
}
