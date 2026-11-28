package main

import "github.com/gin-gonic/gin"

func handler(c *gin.Context) { c.Status(204) }

func main() {
	r := gin.New(); a := r.Group("/a"); b := a.Group("/b")
	b.GET("/c", handler)
}
