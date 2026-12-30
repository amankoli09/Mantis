# Run inside the target application with bin/rails runner /path/to/export-rails-routes.rb > routes.json
require 'json'

def expand_optional_path(path)
  match = path.match(/\((\/[^()]*)\)/)
  return [path] unless match
  prefix, suffix = path[0...match.begin(0)], path[match.end(0)..]
  expand_optional_path(prefix + match[1] + suffix) + expand_optional_path(prefix + suffix)
end

rows = []
Rails.application.routes.routes.each do |route|
  verb = route.verb.to_s
  next if verb.empty?
  template = route.path.spec.to_s.sub(/\(\.:format\)\z/, '')
  if template.count('(') > 8
    warn "Skipping unsupported route: #{verb} #{template}"
    next
  end
  expand_optional_path(template).each do |path|
    path = path.gsub(/\*([A-Za-z_]\w*)/, '{*\\1}').gsub(/:([A-Za-z_]\w*)/, '{\\1}')
    rows << { method: verb, path: path, name: route.name.to_s }
  end
end
puts JSON.pretty_generate(rows.uniq)
