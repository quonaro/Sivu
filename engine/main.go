//go:build js && wasm

// Bookshelf engine - js/wasm bindings. The logic lives in isbn.go
// (build-tag-free, covered by go test); this file only bridges to JS.

package main

import "syscall/js"

//	window.Engine.isbn = {
//	  normalize(raw) -> string
//	  valid(raw) -> boolean
//	  to13(raw) -> string | null   (accepts ISBN-10 or ISBN-13)
//	  to10(raw) -> string | null
//	}
func main() {
	isbn := js.Global().Get("Object").New()

	isbn.Set("normalize", js.FuncOf(func(_ js.Value, args []js.Value) any {
		return js.ValueOf(NormalizeISBN(args[0].String()))
	}))

	isbn.Set("valid", js.FuncOf(func(_ js.Value, args []js.Value) any {
		s := NormalizeISBN(args[0].String())
		return js.ValueOf(ValidISBN10(s) || ValidISBN13(s))
	}))

	isbn.Set("to13", js.FuncOf(func(_ js.Value, args []js.Value) any {
		s := NormalizeISBN(args[0].String())
		if ValidISBN13(s) {
			return js.ValueOf(s)
		}
		if out, ok := ISBN10To13(s); ok {
			return js.ValueOf(out)
		}
		return js.Null()
	}))

	isbn.Set("to10", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if out, ok := ISBN13To10(NormalizeISBN(args[0].String())); ok {
			return js.ValueOf(out)
		}
		return js.Null()
	}))

	engine := js.Global().Get("Object").New()
	engine.Set("isbn", isbn)
	js.Global().Set("Engine", engine)
	select {}
}
