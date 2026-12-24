package main

import (
	"strconv"
	"strings"
	"unicode"
)

// NormalizeISBN keeps digits and the trailing X, dropping hyphens, spaces
// and any other separator ("978-5-389-01666-8" -> "9785389016668").
func NormalizeISBN(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		switch {
		case unicode.IsDigit(r):
			b.WriteRune(r)
		case r == 'x' || r == 'X':
			b.WriteRune('X')
		}
	}
	return b.String()
}

// ValidISBN10 checks the weighted mod-11 rule; the last char may be X (=10).
func ValidISBN10(s string) bool {
	if len(s) != 10 {
		return false
	}
	sum := 0
	for i := 0; i < 10; i++ {
		c := s[i]
		var v int
		switch {
		case c == 'X' && i == 9:
			v = 10
		case c >= '0' && c <= '9':
			v = int(c - '0')
		default:
			return false
		}
		sum += (10 - i) * v
	}
	return sum%11 == 0
}

// ValidISBN13 checks the alternating 1/3 weighted mod-10 rule.
func ValidISBN13(s string) bool {
	if len(s) != 13 {
		return false
	}
	sum := 0
	for i := 0; i < 13; i++ {
		c := s[i]
		if c < '0' || c > '9' {
			return false
		}
		v := int(c - '0')
		if i%2 == 1 {
			v *= 3
		}
		sum += v
	}
	return sum%10 == 0
}

// checkDigit13 returns the check digit for the first 12 digits of an EAN-13.
func checkDigit13(first12 string) byte {
	sum := 0
	for i := 0; i < 12; i++ {
		v := int(first12[i] - '0')
		if i%2 == 1 {
			v *= 3
		}
		sum += v
	}
	return byte('0' + (10-sum%10)%10)
}

// ISBN10To13 converts a valid ISBN-10 to its 978-prefixed ISBN-13.
func ISBN10To13(s string) (string, bool) {
	if len(s) != 10 || !ValidISBN10(s) {
		return "", false
	}
	body := "978" + s[:9]
	return body + string(checkDigit13(body)), true
}

// ISBN13To10 converts a valid 978-prefixed ISBN-13 back to ISBN-10.
// 979-prefixed ISBNs have no ISBN-10 equivalent.
func ISBN13To10(s string) (string, bool) {
	if len(s) != 13 || !ValidISBN13(s) || s[:3] != "978" {
		return "", false
	}
	body := s[3:12]
	sum := 0
	for i := 0; i < 9; i++ {
		sum += (10 - i) * int(body[i]-'0')
	}
	check := (11 - sum%11) % 11
	if check == 10 {
		return body + "X", true
	}
	return body + strconv.Itoa(check), true
}
