package main

import "testing"

func TestNormalizeISBN(t *testing.T) {
	cases := map[string]string{
		"978-5-389-01666-8":  "9785389016668",
		" 0 306 40615 x ":    "030640615X",
		"ISBN 9785389016668": "9785389016668",
		"978_5_389_01666_8":  "9785389016668",
	}
	for in, want := range cases {
		if got := NormalizeISBN(in); got != want {
			t.Errorf("NormalizeISBN(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestValidISBN(t *testing.T) {
	for _, s := range []string{"0306406152", "043942089X", "9785389016668", "9780306406157"} {
		if !ValidISBN10(s) && !ValidISBN13(s) {
			t.Errorf("%q should be valid", s)
		}
	}
	for _, s := range []string{"0306406153", "9785389016669", "1234567890", "", "978538901666"} {
		if ValidISBN10(s) || ValidISBN13(s) {
			t.Errorf("%q should be invalid", s)
		}
	}
}

func TestISBNConvert(t *testing.T) {
	if got, ok := ISBN10To13("0306406152"); !ok || got != "9780306406157" {
		t.Errorf("ISBN10To13 = %q, %v", got, ok)
	}
	if got, ok := ISBN13To10("9780306406157"); !ok || got != "0306406152" {
		t.Errorf("ISBN13To10 = %q, %v", got, ok)
	}
	if _, ok := ISBN13To10("9791234567896"); ok {
		t.Error("979-prefixed ISBN-13 must not convert to ISBN-10")
	}
	if _, ok := ISBN10To13("0306406153"); ok {
		t.Error("invalid ISBN-10 must not convert")
	}
}
