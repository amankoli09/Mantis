require 'logger'
require 'action_dispatch'
module Rails
  def self.application
    @application
  end
  def self.application=(value)
    @application = value
  end
end
routes = ActionDispatch::Routing::RouteSet.new
routes.draw do
  get '/items/:id', to: 'items#show'
  get '/files/*path', to: 'files#show'
end
Rails.application = Struct.new(:routes).new(routes)
load File.expand_path('scripts/export-rails-routes.rb', Dir.pwd)
