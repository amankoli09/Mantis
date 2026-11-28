package main

import "github.com/gin-gonic/gin"

func main() {
	r := gin.New()
	r.GET("/users/:id", func(c *gin.Context) { _ = c.Param("id") })
}
