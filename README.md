# Prerenderizado

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 19.2.26.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Export static HTML views

The project includes a CLI named `export-views` that prerenders the configured routes and copies only the generated HTML files to the root `HTML/` folder using flat filenames.

```bash
npm run export:views
```

To make the command available globally from this checkout:

```bash
npm link
export-views
```

Routes are configured in `NAUF/export-html.config.json`. Parameterized routes use explicit values:

```json
{
  "outputDir": "HTML",
  "cleanHtml": true,
  "routes": ["/"],
  "parameterizedRoutes": [
    {
      "route": "/usuarios/:id",
      "params": {
        "id": ["42", "128", "204"]
      }
    }
  ]
}
```

Use `export-views init --force` to regenerate the JSON and choose values for parameterized routes interactively. Use `export-views routes` to preview the final expanded route list.

Example output files:

```txt
HTML/index.html
HTML/usuarios_42_index.html
HTML/usuarios_128_index.html
```

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
