// The smallest web app in each language. Only the body of its one function differs from test to test.
// Inside the body, "q" is a text and "n" a number that a visitor sent.
const indent = (body, by) => body.split('\n').map((l) => (l ? ' '.repeat(by) + l : l)).join('\n');

export const APPS = {
  Java: (body, more = '') => ({
    'src/main/java/shop/ItemController.java': `package shop;

@RestController
public class ItemController {
  private final JdbcTemplate db;
  private final ItemRepository items;
  private final UserRepository users;

  @GetMapping("/items")
  public Object list(@RequestParam String q, @RequestParam int n, HttpServletRequest request, HttpServletResponse response, HttpSession session) throws Exception {
${indent(body, 4)}
  }
${more}
}
`,
  }),
  Kotlin: (body, more = '') => ({
    'src/main/kotlin/shop/ItemController.kt': `package shop

@RestController
class ItemController(private val db: JdbcTemplate, private val items: ItemRepository, private val users: UserRepository) {

  @GetMapping("/items")
  fun list(@RequestParam q: String, @RequestParam n: Int, request: HttpServletRequest, response: HttpServletResponse): Any {
${indent(body, 4)}
  }
${more}
}
`,
  }),
  'C#': (body, more = '') => ({
    'Controllers/ItemsController.cs': `using Microsoft.AspNetCore.Mvc;

namespace Shop.Controllers;

public class ItemsController : Controller {
  private readonly ShopContext _context;
  private readonly HttpClient _client;

  [HttpGet("/items")]
  public async Task<IActionResult> List(string q, int n) {
${indent(body, 4)}
  }
${more}
}
`,
  }),
  Go: (body, more = '') => ({
    'main.go': `package main

import (
	"fmt"
	"net/http"
	"strconv"
)

func list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	n, err := strconv.Atoi(r.URL.Query().Get("n"))
	if err != nil {
		http.Error(w, "n is not a number", http.StatusBadRequest)
		return
	}
${indent(body, 4)}
}

func main() {
	http.HandleFunc("GET /items", list)
	log.Fatal(http.ListenAndServe(":8080", nil))
}
${more}
`,
  }),
  Ruby: (body, more = '') => ({
    'app/controllers/items_controller.rb': `class ItemsController < ApplicationController
  def index
    q = params[:q]
    n = params[:n].to_i
${indent(body, 4)}
  end
${more}
end
`,
    'config/routes.rb': 'Rails.application.routes.draw do\n  resources :items, only: [:index, :create]\n  post "/login", to: "items#login"\nend\n',
  }),
};
